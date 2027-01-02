// Package store gemmer og søger i fortidsminder i PostgreSQL med PostGIS.
package store

import (
	"context"
	_ "embed"
	"errors"
	"fmt"
	"net"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/vestigiadk/findfortiden/internal/kind"
	"github.com/vestigiadk/findfortiden/internal/period"
	"github.com/vestigiadk/findfortiden/internal/wfs"
)

//go:embed schema.sql
var schema string

var (
	ErrNotFound = errors.New("fortidsmindet findes ikke")
	ErrTooFew   = errors.New("for få fortidsminder")
)

type Store struct{ pool *pgxpool.Pool }

func Open(ctx context.Context, dsn string) (*Store, error) {
	pool, err := Connect(ctx, dsn)
	if err != nil {
		return nil, err
	}
	return &Store{pool}, nil
}

// Connect åbner en database og prøver igen, hvis netværket er kortvarigt væk.
func Connect(ctx context.Context, dsn string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, err
	}
	dialer := &net.Dialer{Timeout: 3 * time.Second}
	cfg.ConnConfig.DialFunc = retryDial(dialer.DialContext, 200*time.Millisecond)
	cfg.ConnConfig.LookupFunc = retryLookup(net.DefaultResolver.LookupHost, 200*time.Millisecond)
	return pgxpool.NewWithConfig(ctx, cfg)
}

func (s *Store) Close() { s.pool.Close() }

// Migrate opretter skemaet, hvis det mangler.
func (s *Store) Migrate(ctx context.Context) error {
	_, err := s.pool.Exec(ctx, schema)
	return err
}

type Monument struct {
	ID             int
	SiteNo         string
	ProtectionID   string
	Name           string
	Museum         string
	ProtectionZone bool
	Type           string
	Dating         string
	Period         string
	SourceURL      string
	Lon, Lat       float64
	Attraction     string // world, national, local eller tom
	Sign           bool
	Visit          string // inside eller outside for fredede bygninger, ellers tom
	Church         bool
}

// groupDistance er den største afstand i meter fra et fortidsminde til det næste i
// samme gruppe. Med 500 m samles 93 procent af dem, der har et med samme navn inden
// for en kilometer, og kun 3 procent af grupperne er mere end en kilometer lange.
// En større afstand slår flere grupper sammen, end den danner.
const groupDistance = 500

// Normalize gør søgning ufølsom over for store bogstaver og for å/aa.
func Normalize(s string) string {
	return strings.ReplaceAll(strings.ToLower(strings.Join(strings.Fields(s), " ")), "å", "aa")
}

// searchText er den tekst, en søgning ser på.
func searchText(m wfs.Monument, period string) string {
	parts := []string{m.Name, m.Type, m.Dating, period, m.SiteNo, m.ProtectionID, kind.Words(m.Type)}
	if strings.Contains(m.Name, "-") {
		parts = append(parts, strings.ReplaceAll(m.Name, "-", "")) // Så »jellingstenen« finder Jelling-stenen.
	}
	if m.Attraction == "world" {
		parts = append(parts, "verdensarv")
		if m.Type == "Borg/Voldsted" { // Ringborgene er de eneste voldsteder på listen.
			parts = append(parts, "vikingeborge ringborge")
		}
	}
	if b := m.Building; b != nil {
		parts = append(parts, "fredet bygning fredede bygninger", b.Municipality, b.Address)
	}
	if c := m.Church; c != nil {
		parts = append(parts, c.Municipality)
	}
	return Normalize(strings.Join(parts, " "))
}

// Replace udskifter hele datasættet i én transaktion, så læsere enten ser det
// gamle eller det nye. Et datasæt under minCount eller under 90 procent af det
// nuværende afvises, så et ufuldstændigt svar ikke tømmer guiden.
func (s *Store) Replace(ctx context.Context, ms []wfs.Monument, minCount int) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	// Forhindrer to samtidige importer.
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(727001)`); err != nil {
		return err
	}
	var current int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM monument`).Scan(&current); err != nil {
		return err
	}
	if required := max(minCount, current*9/10); len(ms) < required {
		return fmt.Errorf("%w: fik %d, kræver mindst %d", ErrTooFew, len(ms), required)
	}
	if _, err := tx.Exec(ctx, `CREATE TEMP TABLE incoming (LIKE monument INCLUDING DEFAULTS) ON COMMIT DROP;
		ALTER TABLE incoming DROP COLUMN geom, ADD COLUMN x float8, ADD COLUMN y float8`); err != nil {
		return err
	}
	cols := []string{"id", "site_no", "protection_id", "name", "museum", "protection_zone", "type", "dating", "period", "source_url", "search", "articles", "access", "attraction", "sign", "visit", "building", "church", "x", "y"}
	_, err = tx.CopyFrom(ctx, pgx.Identifier{"incoming"}, cols, pgx.CopyFromSlice(len(ms), func(i int) ([]any, error) {
		m := ms[i]
		p := period.Of(m.Dating)
		search := searchText(m, p)
		return []any{m.ID, m.SiteNo, m.ProtectionID, m.Name, m.Museum, m.ProtectionZone, m.Type, m.Dating, p, m.URL, search, append([]wfs.Article{}, m.Articles...), m.Access, m.Attraction, m.Sign, m.Visit, m.Building, m.Church, m.X, m.Y}, nil
	}))
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM monument`); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO monument (id, site_no, protection_id, name, museum, protection_zone, type, dating, period, source_url, search, articles, access, attraction, sign, visit, building, church, geom)
		SELECT id, site_no, protection_id, name, museum, protection_zone, type, dating, period, source_url, search, articles, access, attraction, sign, visit, building, church,
		       ST_Transform(ST_SetSRID(ST_MakePoint(x, y), 25832), 4326) FROM incoming`); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE monument SET group_id = g.group_id FROM (
			SELECT id, min(id) OVER (PARTITION BY name, register, cluster) AS group_id FROM (
				SELECT id, name, register, ST_ClusterDBSCAN(ST_MakePoint(x, y), $1, 1) OVER (PARTITION BY name, register) AS cluster
				FROM (SELECT *, CASE WHEN church IS NOT NULL THEN 2 WHEN visit <> '' THEN 1 ELSE 0 END AS register FROM incoming) AS i) AS c) AS g
		WHERE g.id = monument.id`, float64(groupDistance)); err != nil {
		return err
	}
	points, err := queryPoints(ctx, tx, Filter{})
	if err != nil {
		return err
	}
	body, err := GeoJSON(points)
	if err != nil {
		return err
	}
	if body, err = gzipped(body); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE import_run SET points = NULL WHERE points IS NOT NULL`); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO import_run (count, points) VALUES ($1, $2)`, len(ms), body); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `VACUUM ANALYZE monument`)
	return err
}

type BBox struct{ West, South, East, North float64 }

// Det, guiden viser: Fund og Fortidsminder, Fredede og Bevaringsværdige Bygninger og vores egen liste over kirker.
const (
	Monuments = "monuments"
	Buildings = "buildings"
	Churches  = "churches"
)

type Filter struct {
	Query string
	Types []string
	// NotOther udvider Types med alle typer, der ikke står her.
	NotOther []string
	Periods  []string
	BBox     *BBox
	// WorthVisiting vælger seværdigheder, steder med skilt, bygninger, man kan besøge, og alle kirker.
	WorthVisiting bool
	// Group vælger fortidsminderne i én gruppe.
	Group int
	// Register er Monuments, Buildings, Churches eller tom for dem alle.
	Register string
}

func (f Filter) IsZero() bool {
	return f.Query == "" && len(f.Types) == 0 && len(f.NotOther) == 0 && len(f.Periods) == 0 && f.BBox == nil && !f.WorthVisiting && f.Group == 0 && f.Register == ""
}

func (f Filter) where() (string, []any) {
	var conds []string
	var args []any
	arg := func(v any) string { args = append(args, v); return "$" + strconv.Itoa(len(args)) }
	escape := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	for _, word := range strings.Fields(Normalize(f.Query)) {
		conds = append(conds, "search LIKE "+arg("%"+escape.Replace(word)+"%"))
	}
	switch {
	case len(f.NotOther) > 0:
		conds = append(conds, "(type = ANY("+arg(append([]string{}, f.Types...))+") OR type <> ALL("+arg(f.NotOther)+"))")
	case len(f.Types) > 0:
		conds = append(conds, "type = ANY("+arg(f.Types)+")")
	}
	if len(f.Periods) > 0 {
		conds = append(conds, "period = ANY("+arg(f.Periods)+")")
	}
	if b := f.BBox; b != nil {
		conds = append(conds, fmt.Sprintf("geom && ST_MakeEnvelope(%s, %s, %s, %s, 4326)", arg(b.West), arg(b.South), arg(b.East), arg(b.North)))
	}
	if f.WorthVisiting {
		conds = append(conds, worthVisiting)
	}
	if f.Group != 0 {
		conds = append(conds, groupOf+" = "+arg(f.Group))
	}
	switch f.Register {
	case Monuments:
		conds = append(conds, "m.visit = '' AND m.church IS NULL")
	case Buildings:
		conds = append(conds, "m.visit <> ''")
	case Churches:
		conds = append(conds, "m.church IS NOT NULL")
	}
	if len(conds) == 0 {
		return "", nil
	}
	return " WHERE " + strings.Join(conds, " AND "), args
}

const columns = `id, site_no, protection_id, name, museum, protection_zone, type, dating, period, source_url, ST_X(geom) AS lon, ST_Y(geom) AS lat, m.attraction, m.sign, m.visit, m.church IS NOT NULL`

// groupOf er fortidsmindet selv, indtil grupperne er importeret.
const groupOf = `COALESCE(m.group_id, m.id)`

// rank sætter de vigtigste seværdigheder først.
const rank = `array_position(ARRAY['world', 'national', 'local', ''], m.attraction::text)`

// worthVisiting er seværdigheder, steder med skilt, fredede bygninger, man kan komme ind i, og alle kirker.
// Kortet filtrerer selv efter samme regel i usePoints i frontend/src/api/client.ts.
const worthVisiting = `(m.attraction <> '' OR m.sign OR m.visit = 'inside' OR m.church IS NOT NULL)`

// monuments bruges i stedet for tabellen, når en forespørgsel nævner kolonner, som
// først kommer ved næste import. Mangler en af dem i tabellen, finder PostgreSQL
// navnet i missing, så en ny version af guiden virker imens.
const monuments = `(SELECT '' AS attraction, false AS sign, NULL::integer AS group_id, '' AS visit, NULL::jsonb AS church) AS missing,
	LATERAL (SELECT id, site_no, protection_id, name, museum, protection_zone, type, dating, period, source_url, search, geom, attraction, sign, group_id, visit, church FROM monument) AS m`

// nameLacks er 0, når alle søgeordene står i navnet, og ellers 1. Den bruger kun
// argumenter, der står bagest, så den kan føjes til en forespørgsel med where.
func (f Filter) nameLacks(args []any) (string, []any) {
	words := strings.Fields(strings.ReplaceAll(Normalize(f.Query), "-", ""))
	if len(words) == 0 {
		return "0", args
	}
	conds := make([]string, len(words))
	for i, w := range words {
		args = append(args, w)
		conds[i] = fmt.Sprintf(`strpos(replace(replace(lower(name COLLATE "da-x-icu"), 'å', 'aa'), '-', ''), $%d) > 0`, len(args))
	}
	return "CASE WHEN " + strings.Join(conds, " AND ") + " THEN 0 ELSE 1 END", args
}

// ranked fortæller, om de vigtigste seværdigheder skal stå først.
func (f Filter) ranked() bool { return f.WorthVisiting || f.Query != "" }

// Search returnerer én side af resultaterne og det samlede antal. Navnene står i
// dansk rækkefølge: æ, ø og å efter z, og aa som å. I en søgning kommer de, der
// hedder det, man søger efter, først. I den og blandt steder, der er værd at besøge,
// står de vigtigste seværdigheder øverst.
func (s *Store) Search(ctx context.Context, f Filter, limit, offset int) ([]Monument, int, error) {
	where, args := f.where()
	var total int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM `+monuments+where, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	first := ""
	if f.ranked() {
		first, args = f.nameLacks(args)
		first += ` + 0, ` + rank + `, ` // Et tal for sig selv ville være et kolonnenummer.
	}
	n := len(args)
	rows, err := s.pool.Query(ctx, fmt.Sprintf(`SELECT %s FROM %s%s ORDER BY %sname COLLATE "da-x-icu", id LIMIT $%d OFFSET $%d`, columns, monuments, where, first, n+1, n+2), append(args, limit, offset)...)
	if err != nil {
		return nil, 0, err
	}
	ms, err := pgx.CollectRows(rows, pgx.RowToStructByPos[Monument])
	return ms, total, err
}

// Group er fortidsminder med samme navn, der ligger tæt sammen. Et fortidsminde
// uden andre omkring sig er en gruppe for sig selv.
type Group struct {
	Monument // den vigtigste i gruppen, ellers den med det laveste id
	GroupID  int
	Count    int
	Types    []string
	Periods  []string
	AnySign  bool
}

// Groups returnerer én side af grupperne i samme rækkefølge som Search, antallet
// af grupper og antallet af fortidsminder. Kun fortidsminder, der matcher
// filteret, tæller med i en gruppe.
func (s *Store) Groups(ctx context.Context, f Filter, limit, offset int) (gs []Group, groups, total int, err error) {
	where, args := f.where()
	if err := s.pool.QueryRow(ctx, `SELECT count(DISTINCT `+groupOf+`), count(*) FROM `+monuments+where, args...).Scan(&groups, &total); err != nil {
		return nil, 0, 0, err
	}
	first := ""
	lacks, args := f.nameLacks(args)
	if f.ranked() {
		first = "lacks, rank, "
	}
	n := len(args)
	rows, err := s.pool.Query(ctx, `WITH page AS (
			SELECT `+groupOf+` AS group_id, name, `+lacks+` AS lacks, min(`+rank+`) AS rank, count(*)::int AS count,
			       (array_agg(id ORDER BY `+rank+`, id))[1] AS first, array_agg(DISTINCT type) AS types,
			       array_agg(DISTINCT period) AS periods, bool_or(m.sign) AS any_sign
			FROM `+monuments+where+` GROUP BY 1, 2
			ORDER BY `+first+`name COLLATE "da-x-icu", 1 LIMIT $`+strconv.Itoa(n+1)+` OFFSET $`+strconv.Itoa(n+2)+`)
		SELECT f.*, page.group_id, page.count, page.types, page.periods, page.any_sign
		FROM page JOIN LATERAL (SELECT `+columns+` FROM `+monuments+` WHERE id = page.first) AS f ON true
		ORDER BY `+first+`page.name COLLATE "da-x-icu", page.group_id`, append(args, limit, offset)...)
	if err != nil {
		return nil, 0, 0, err
	}
	gs, err = pgx.CollectRows(rows, pgx.RowToStructByPos[Group])
	return gs, groups, total, err
}

// Named henter navn og type for fortidsminderne. De, der ikke er i registeret længere, mangler i svaret.
func (s *Store) Named(ctx context.Context, ids []int) (map[int]Named, error) {
	rows, err := s.pool.Query(ctx, `SELECT id, name, type FROM monument WHERE id = ANY($1)`, ids)
	if err != nil {
		return nil, err
	}
	found := map[int]Named{}
	var id int
	var n Named
	_, err = pgx.ForEachRow(rows, []any{&id, &n.Name, &n.Type}, func() error {
		found[id] = n
		return nil
	})
	return found, err
}

type Named struct{ Name, Type string }

func (s *Store) Get(ctx context.Context, id int) (Monument, error) {
	rows, err := s.pool.Query(ctx, `SELECT `+columns+` FROM `+monuments+` WHERE id = $1`, id)
	if err != nil {
		return Monument{}, err
	}
	m, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByPos[Monument])
	if errors.Is(err, pgx.ErrNoRows) {
		return m, ErrNotFound
	}
	return m, err
}

// Extras er det, der kun vises sammen med ét sted.
type Extras struct {
	Articles []wfs.Article
	Access   *wfs.Access
	Building *wfs.Building
	Church   *wfs.Church
}

// Extras returnerer artikler om stedet og oplysninger om at besøge det.
func (s *Store) Extras(ctx context.Context, id int) (e Extras, err error) {
	// Nye kolonner kommer først ved næste import. Via to_jsonb er en manglende
	// kolonne NULL i stedet for en fejl, så en ny version af guiden virker imens.
	err = s.pool.QueryRow(ctx, `SELECT j->'articles', NULLIF(j->'access', 'null'), NULLIF(j->'building', 'null'), NULLIF(j->'church', 'null') FROM (SELECT to_jsonb(m) AS j FROM monument m WHERE id = $1) _`, id).Scan(&e.Articles, &e.Access, &e.Building, &e.Church)
	if errors.Is(err, pgx.ErrNoRows) {
		return e, ErrNotFound
	}
	return e, err
}

type Point struct {
	ID         int
	Name, Type string
	Period     string
	Lon, Lat   float64
	Attraction string
	Sign       bool
	Group      int // 0 for det fortidsminde, gruppen er opkaldt efter
	Visit      string
	Church     bool
}

// Points returnerer alle punkter, der matcher filteret, til kortet.
func (s *Store) Points(ctx context.Context, f Filter) ([]Point, error) {
	return queryPoints(ctx, s.pool, f)
}

// AllPoints returnerer den gzippede GeoJSON med alle punkter, som importen har
// gemt, og importens id. Uden gemte punkter er svaret nil.
func (s *Store) AllPoints(ctx context.Context) ([]byte, int64, error) {
	var body []byte
	var id int64
	err := s.pool.QueryRow(ctx, `SELECT points, id FROM import_run WHERE points IS NOT NULL ORDER BY id DESC LIMIT 1`).Scan(&body, &id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, 0, nil
	}
	return body, id, err
}

type querier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

func queryPoints(ctx context.Context, q querier, f Filter) ([]Point, error) {
	where, args := f.where()
	rows, err := q.Query(ctx, `SELECT id, name, type, period, ST_X(geom), ST_Y(geom), m.attraction, m.sign, COALESCE(NULLIF(m.group_id, m.id), 0), m.visit, m.church IS NOT NULL FROM `+monuments+where+` ORDER BY id`, args...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Point])
}

// WorthVisiting returnerer antallet af steder, der er værd at besøge.
func (s *Store) WorthVisiting(ctx context.Context) (int, error) {
	var n int
	err := s.pool.QueryRow(ctx, `SELECT count(*) FROM `+monuments+` WHERE `+worthVisiting).Scan(&n)
	return n, err
}

type TypeCount struct {
	Name  string
	Count int
}

// Types returnerer alle anlægstyper med antal, de hyppigste først.
func (s *Store) Types(ctx context.Context) ([]TypeCount, error) {
	rows, err := s.pool.Query(ctx, `SELECT type, count(*)::int FROM monument GROUP BY type ORDER BY 2 DESC, 1`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[TypeCount])
}

// Periods returnerer antallet af fortidsminder i hver hovedperiode.
func (s *Store) Periods(ctx context.Context) (map[string]int, error) {
	rows, err := s.pool.Query(ctx, `SELECT period, count(*)::int FROM monument GROUP BY period`)
	if err != nil {
		return nil, err
	}
	periods := map[string]int{}
	var name string
	var count int
	_, err = pgx.ForEachRow(rows, []any{&name, &count}, func() error { periods[name] = count; return nil })
	return periods, err
}

// LastImport er nul, hvis der ikke er importeret data endnu.
func (s *Store) LastImport(ctx context.Context) (time.Time, error) {
	var t *time.Time
	if err := s.pool.QueryRow(ctx, `SELECT max(finished_at) FROM import_run`).Scan(&t); err != nil || t == nil {
		return time.Time{}, err
	}
	return *t, nil
}
