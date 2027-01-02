// Package building henter fredede bygninger fra Slots- og Kulturstyrelsens WFS. Kun de sager, der står i
// approved.csv, kommer med: registeret rummer også tusindvis af private hjem, som guiden ikke viser vej til.
package building

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/csv"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"

	"github.com/vestigiadk/findfortiden/internal/wfs"
)

const (
	DefaultURL = "https://kulturarv.slks.dk/api/ows/fb/wfs"
	// firstID holder sagernes numre fri af fortidsmindernes. Summen er under grænsen for et 32-bit heltal.
	firstID = 1_000_000_000
	maxID   = math.MaxInt32 - firstID
	// Tjenesten leverer højst så mange poster i ét svar. Der er cirka 7.100 bygninger.
	pageSize = 10000

	buildings = "bygningsinfo_fredningssag"
	areas     = "sag_flade_fredningsomfang"
)

// approved er gennemgået i hånden. Kolonnerne er sagens nummer, guidens egen type, om stedet kan besøges
// (inside) eller kun ses udefra (outside), om nogen bor der, og et punkt i EPSG:25832,
// når registerets ville vise vej til et hjem.
//
//go:embed approved.csv
var approvedCSV []byte

type entry struct {
	kind, visit string
	home        bool
	x, y        float64
}

var approved = mustRead(approvedCSV)

func mustRead(data []byte) map[int]entry {
	r := csv.NewReader(bytes.NewReader(data))
	r.Comma = ';'
	rows, err := r.ReadAll()
	if err != nil {
		panic(err)
	}
	out := make(map[int]entry, len(rows))
	for _, row := range rows[1:] {
		id, err := strconv.Atoi(row[0])
		e := entry{kind: row[1], visit: row[2], home: row[3] == "home"}
		if row[4] != "" {
			var errX, errY error
			e.x, errX = strconv.ParseFloat(row[4], 64)
			e.y, errY = strconv.ParseFloat(row[5], 64)
			err = errors.Join(err, errX, errY)
		}
		if _, twice := out[id]; err != nil || twice || id < 1 || id > maxID || e.kind == "" || (e.visit != wfs.Inside && e.visit != wfs.Outside) {
			panic(fmt.Sprintf("approved.csv: ugyldig linje %v", row))
		}
		out[id] = e
	}
	return out
}

type Client struct {
	URL  string
	HTTP *http.Client
}

// Fetch henter de godkendte steder. En sag kan have mange bygninger, men bliver til ét sted.
func (c Client) Fetch(ctx context.Context) ([]wfs.Monument, error) {
	fs, err := c.get(ctx, buildings, nil)
	if err != nil {
		return nil, err
	}
	bySite := group(fs)
	// Enkelte sager har ingen bygninger i registeret, kun det fredede område.
	var missing []int
	for id := range approved {
		if len(bySite[id]) == 0 {
			missing = append(missing, id)
		}
	}
	if len(missing) > len(approved)/10 {
		return nil, fmt.Errorf("%d af %d godkendte sager mangler i svaret", len(missing), len(approved))
	}
	if len(missing) > 0 {
		slices.Sort(missing)
		if fs, err = c.get(ctx, areas, missing); err != nil {
			return nil, err
		}
		for id, parts := range group(fs) {
			bySite[id] = parts
		}
	}
	return sites(bySite), nil
}

func group(fs []feature) map[int][]feature {
	out := map[int][]feature{}
	for _, f := range fs {
		if _, ok := approved[f.Site]; ok {
			out[f.Site] = append(out[f.Site], f)
		}
	}
	return out
}

func sites(bySite map[int][]feature) []wfs.Monument {
	out := make([]wfs.Monument, 0, len(bySite))
	names := map[string]int{}
	for id, parts := range bySite {
		m := site(id, approved[id], parts)
		names[m.Name]++
		out = append(out, m)
	}
	// »Tinghuset« og »Apoteket« findes i flere byer.
	for i := range out {
		if m := &out[i]; names[m.Name] > 1 && m.Building.Municipality != "" {
			m.Name += ", " + m.Building.Municipality
		}
	}
	slices.SortFunc(out, func(a, b wfs.Monument) int { return a.ID - b.ID })
	return out
}

func site(id int, e entry, parts []feature) wfs.Monument {
	first := parts[0]
	m := wfs.Monument{
		ID: firstID + id, SiteNo: strconv.Itoa(id), Name: clean(first.Name), Type: e.kind, Dating: dating(parts),
		URL: first.URL, X: e.x, Y: e.y, Visit: e.visit,
		Building: &wfs.Building{Municipality: clean(first.Municipality), Home: e.home},
	}
	if m.X == 0 {
		m.X, m.Y = middle(parts)
	}
	if !e.home {
		m.Building.Address = address(parts)
	}
	return m
}

// address er tom, når bygningerne har hver sin.
func address(parts []feature) string {
	a := clean(parts[0].Address)
	for _, p := range parts {
		if clean(p.Address) != a {
			return ""
		}
	}
	return a
}

// dating bruger byggeårene i BBR. Året 1000 betyder, at det er ukendt.
func dating(parts []feature) string {
	oldest, several := 0, false
	for _, p := range parts {
		year, err := strconv.Atoi(strings.TrimSpace(p.Year))
		if err != nil || year <= 1000 {
			continue
		}
		several = several || (oldest != 0 && year != oldest)
		if oldest == 0 || year < oldest {
			oldest = year
		}
	}
	switch {
	case oldest == 0:
		return "Byggeår ukendt"
	case several:
		return fmt.Sprintf("Ældste del opført %d", oldest)
	default:
		return fmt.Sprintf("Opført %d", oldest)
	}
}

// middle er den bygning, der ligger nærmest midten. Selve midten kan være en gårdsplads eller en sø.
func middle(parts []feature) (x, y float64) {
	var cx, cy float64
	for _, p := range parts {
		cx, cy = cx+p.x/float64(len(parts)), cy+p.y/float64(len(parts))
	}
	best := slices.MinFunc(parts, func(a, b feature) int {
		return int(math.Hypot(a.x-cx, a.y-cy)*100) - int(math.Hypot(b.x-cx, b.y-cy)*100)
	})
	return best.x, best.y
}

func clean(s string) string { return strings.Join(strings.Fields(s), " ") }

type feature struct {
	Site         int    `xml:"sag_id"`
	Name         string `xml:"sag_navn"`
	Address      string `xml:"adresse"`
	Municipality string `xml:"kommune"`
	Year         string `xml:"bbr_opfoerelsesaar"`
	URL          string `xml:"url"`
	Lower        string `xml:"boundedBy>Envelope>lowerCorner"`
	Upper        string `xml:"boundedBy>Envelope>upperCorner"`
	x, y         float64
}

func (c Client) get(ctx context.Context, layer string, sites []int) ([]feature, error) {
	q := url.Values{
		"SERVICE": {"WFS"}, "VERSION": {"2.0.0"}, "REQUEST": {"GetFeature"},
		"TYPENAMES": {"fb:" + layer}, "count": {strconv.Itoa(pageSize)},
	}
	if len(sites) > 0 {
		var f strings.Builder
		for _, id := range sites {
			fmt.Fprintf(&f, "<PropertyIsEqualTo><ValueReference>sag_id</ValueReference><Literal>%d</Literal></PropertyIsEqualTo>", id)
		}
		filter := f.String()
		if len(sites) > 1 {
			filter = "<Or>" + filter + "</Or>"
		}
		q.Set("FILTER", `<Filter xmlns="http://www.opengis.net/fes/2.0">`+filter+"</Filter>")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.URL+"?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "fortidsminder/0.1 (+https://github.com/vestigiadk/findfortiden)")
	res, err := c.HTTP.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s: uventet HTTP-status %s", layer, res.Status)
	}
	fs, err := parse(res.Body, layer)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", layer, err)
	}
	if len(fs) >= pageSize {
		return nil, fmt.Errorf("%s: svaret er afkortet ved %d poster", layer, pageSize)
	}
	return fs, nil
}

// parse læser et GML-svar. Fejlsvar kommer også med HTTP 200 og afvises her.
func parse(r io.Reader, layer string) ([]feature, error) {
	dec := xml.NewDecoder(r)
	var out []feature
	sawCollection := false
	for {
		tok, err := dec.Token()
		if errors.Is(err, io.EOF) {
			if !sawCollection {
				return nil, errors.New("svaret er ikke en FeatureCollection")
			}
			return out, nil
		}
		if err != nil {
			return nil, err
		}
		el, ok := tok.(xml.StartElement)
		if !ok {
			continue
		}
		switch el.Name.Local {
		case "ExceptionReport":
			return nil, errors.New("WFS'en svarede med en ExceptionReport")
		case "FeatureCollection":
			sawCollection = true
		case layer:
			var f feature
			if err := dec.DecodeElement(&f, &el); err != nil {
				return nil, err
			}
			var x1, y1, x2, y2 float64
			if _, err := fmt.Sscan(f.Lower+" "+f.Upper, &x1, &y1, &x2, &y2); err != nil {
				return nil, fmt.Errorf("sag %d: ugyldig position: %w", f.Site, err)
			}
			f.x, f.y = (x1+x2)/2, (y1+y2)/2
			out = append(out, f)
		}
	}
}
