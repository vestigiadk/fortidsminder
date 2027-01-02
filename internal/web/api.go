package web

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"log/slog"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"github.com/vestigiadk/findfortiden/internal/kind"
	"github.com/vestigiadk/findfortiden/internal/museum"
	"github.com/vestigiadk/findfortiden/internal/period"
	"github.com/vestigiadk/findfortiden/internal/place"
	"github.com/vestigiadk/findfortiden/internal/store"
	"github.com/vestigiadk/findfortiden/internal/wfs"
)

// Beskrivelsen er kontrakten med frontenden. Testene holder svarene op mod den.
//
//go:embed openapi.yaml
var openAPI []byte

const (
	maxPageSize = 100
	maxPlaces   = 5
)

type apiMonument struct {
	ID         int     `json:"id"`
	Name       string  `json:"name"`
	Type       string  `json:"type"`
	Dating     string  `json:"dating"`
	Period     string  `json:"period"`
	Lon        float64 `json:"lon"`
	Lat        float64 `json:"lat"`
	Attraction string  `json:"attraction,omitempty"`
	Sign       bool    `json:"sign,omitempty"`
	Visit      string  `json:"visit,omitempty"`
	Church     bool    `json:"church,omitempty"`
}

type apiMonumentDetails struct {
	apiMonument
	Museum         string       `json:"museum"`
	MuseumURL      string       `json:"museumUrl,omitempty"`
	SiteNo         string       `json:"siteNo"`
	ProtectionID   string       `json:"protectionId"`
	ProtectionZone bool         `json:"protectionZone"`
	SourceURL      string       `json:"sourceUrl"`
	Articles       []apiArticle `json:"articles"`
	Access         *apiAccess   `json:"access,omitempty"`
	Building       *apiBuilding `json:"building,omitempty"`
	Municipality   string       `json:"municipality,omitempty"`
	Website        string       `json:"website,omitempty"`
}

type apiBuilding struct {
	Municipality string `json:"municipality,omitempty"`
	Address      string `json:"address,omitempty"`
	Home         bool   `json:"home,omitempty"`
}

type apiAccess struct {
	Parking          *apiFacility `json:"parking,omitempty"`
	Toilet           *apiFacility `json:"toilet,omitempty"`
	WheelchairToilet *apiFacility `json:"wheelchairToilet,omitempty"`
	Site             *apiSite     `json:"site,omitempty"`
}

type apiFacility struct {
	Distance   int     `json:"distance"`
	Lon        float64 `json:"lon"`
	Lat        float64 `json:"lat"`
	Wheelchair string  `json:"wheelchair,omitempty"`
}

type apiSite struct {
	Name       string `json:"name"`
	Wheelchair string `json:"wheelchair"`
}

func accessOf(a *wfs.Access) *apiAccess {
	if a == nil {
		return nil
	}
	return &apiAccess{(*apiFacility)(a.Parking), (*apiFacility)(a.Toilet), (*apiFacility)(a.WheelchairToilet), (*apiSite)(a.Site)}
}

type apiArticle struct {
	Title string `json:"title"`
	URL   string `json:"url"`
}

type apiPage struct {
	Total    int           `json:"total"`
	Page     int           `json:"page"`
	PageSize int           `json:"pageSize"`
	Items    []apiMonument `json:"items"`
}

type apiGroup struct {
	ID      int         `json:"id"`
	Count   int         `json:"count"`
	Types   []string    `json:"types"`
	Periods []string    `json:"periods"`
	Sign    bool        `json:"sign,omitempty"`
	First   apiMonument `json:"first"`
}

type apiGroupPage struct {
	Total    int        `json:"total"`
	Groups   int        `json:"groups"`
	Page     int        `json:"page"`
	PageSize int        `json:"pageSize"`
	Items    []apiGroup `json:"items"`
}

type apiCount struct {
	Name  string `json:"name"`
	Count int    `json:"count"`
}

type apiType struct {
	Name  string `json:"name"`
	Count int    `json:"count"`
	Group string `json:"group"`
}

type apiMeta struct {
	Total         int        `json:"total"`
	UpdatedAt     *time.Time `json:"updatedAt"`
	Types         []apiType  `json:"types"`
	Periods       []apiCount `json:"periods"`
	WorthVisiting int        `json:"worthVisiting"`
	MapLayers     bool       `json:"mapLayers"`
	Accounts      bool       `json:"accounts"`
}

type apiPlace struct {
	Name         string  `json:"name"`
	Kind         string  `json:"kind"`
	Municipality string  `json:"municipality,omitempty"`
	West         float64 `json:"west"`
	South        float64 `json:"south"`
	East         float64 `json:"east"`
	North        float64 `json:"north"`
}

type apiPlaces struct {
	Items []apiPlace `json:"items"`
}

func (s *server) registerAPI(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/v1/monuments", s.apiSearch)
	mux.HandleFunc("GET /api/v1/monuments/{id}", s.apiMonument)
	mux.HandleFunc("GET /api/v1/monuments.geojson", s.apiPoints)
	mux.HandleFunc("GET /api/v1/groups", s.apiGroups)
	mux.HandleFunc("GET /api/v1/places", s.apiPlaces)
	mux.HandleFunc("GET /api/v1/meta", s.apiMeta)
	if s.tiles != nil {
		mux.Handle("GET /api/v1/tiles/{layer}/{z}/{x}/{y}", s.tiles)
	}
	if s.accounts != nil {
		s.registerAccounts(mux)
	}
	mux.HandleFunc("GET /api/v1/openapi.yaml", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/yaml")
		w.Write(openAPI)
	})
	mux.HandleFunc("GET /api/", func(w http.ResponseWriter, _ *http.Request) { apiFail(w, http.StatusNotFound, nil) })
}

func summary(m store.Monument) apiMonument {
	return apiMonument{m.ID, m.Name, m.Type, m.Dating, m.Period, m.Lon, m.Lat, m.Attraction, m.Sign, m.Visit, m.Church}
}

// parsePage læser filter, sidetal og sidestørrelse.
func parsePage(q url.Values) (f store.Filter, page, size int, err error) {
	if f, err = parseFilter(q); err != nil {
		return
	}
	if page, err = parseInt(q.Get("page"), 1, maxPage); err != nil {
		return
	}
	size, err = parseInt(q.Get("pageSize"), pageSize, maxPageSize)
	return
}

func (s *server) apiSearch(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	f, page, size, err := parsePage(q)
	if err == nil {
		f.Group, err = parseInt(q.Get("group"), 0, math.MaxInt32)
	}
	if err != nil {
		apiFail(w, http.StatusBadRequest, err)
		return
	}
	ms, total, err := s.db.Search(r.Context(), f, size, (page-1)*size)
	if err != nil {
		apiFail(w, http.StatusInternalServerError, err)
		return
	}
	res := apiPage{Total: total, Page: page, PageSize: size, Items: make([]apiMonument, len(ms))}
	for i, m := range ms {
		res.Items[i] = summary(m)
	}
	apiWrite(w, res)
}

func (s *server) apiGroups(w http.ResponseWriter, r *http.Request) {
	f, page, size, err := parsePage(r.URL.Query())
	if err != nil {
		apiFail(w, http.StatusBadRequest, err)
		return
	}
	gs, groups, total, err := s.db.Groups(r.Context(), f, size, (page-1)*size)
	if err != nil {
		apiFail(w, http.StatusInternalServerError, err)
		return
	}
	res := apiGroupPage{Total: total, Groups: groups, Page: page, PageSize: size, Items: make([]apiGroup, len(gs))}
	for i, g := range gs {
		res.Items[i] = apiGroup{g.GroupID, g.Count, g.Types, g.Periods, g.AnySign, summary(g.Monument)}
	}
	apiWrite(w, res)
}

func (s *server) apiMonument(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 32)
	if err != nil {
		apiFail(w, http.StatusNotFound, nil)
		return
	}
	m, err := s.db.Get(r.Context(), int(id))
	if errors.Is(err, store.ErrNotFound) {
		apiFail(w, http.StatusNotFound, nil)
		return
	}
	if err != nil {
		apiFail(w, http.StatusInternalServerError, err)
		return
	}
	extras, err := s.db.Extras(r.Context(), m.ID)
	if err != nil {
		apiFail(w, http.StatusInternalServerError, err)
		return
	}
	responsible := museum.Lookup(m.Museum)
	res := apiMonumentDetails{summary(m), responsible.Name, responsible.URL, m.SiteNo, m.ProtectionID, m.ProtectionZone, m.SourceURL, make([]apiArticle, len(extras.Articles)), accessOf(extras.Access), (*apiBuilding)(extras.Building), "", ""}
	if extras.Church != nil {
		res.Municipality, res.Website = extras.Church.Municipality, extras.Church.Website
	}
	for i, a := range extras.Articles {
		res.Articles[i] = apiArticle(a)
	}
	apiWrite(w, res)
}

func (s *server) apiPlaces(w http.ResponseWriter, r *http.Request) {
	f, err := parseFilter(url.Values{"q": r.URL.Query()["q"]})
	if err != nil {
		apiFail(w, http.StatusBadRequest, err)
		return
	}
	found := place.Search(f.Query, maxPlaces)
	res := apiPlaces{Items: make([]apiPlace, len(found))}
	for i, p := range found {
		res.Items[i] = apiPlace{p.Name, p.Kind, p.Municipality, p.West, p.South, p.East, p.North}
	}
	apiWrite(w, res)
}

func (s *server) apiMeta(w http.ResponseWriter, r *http.Request) {
	types, err := s.db.Types(r.Context())
	if err != nil {
		apiFail(w, http.StatusInternalServerError, err)
		return
	}
	periods, err := s.db.Periods(r.Context())
	if err != nil {
		apiFail(w, http.StatusInternalServerError, err)
		return
	}
	updated, err := s.db.LastImport(r.Context())
	if err != nil {
		apiFail(w, http.StatusInternalServerError, err)
		return
	}
	worth, err := s.db.WorthVisiting(r.Context())
	if err != nil {
		apiFail(w, http.StatusInternalServerError, err)
		return
	}
	res := apiMeta{WorthVisiting: worth, MapLayers: s.tiles != nil, Accounts: s.accounts != nil, Types: make([]apiType, len(types)), Periods: []apiCount{}}
	for i, t := range types {
		res.Types[i] = apiType{t.Name, t.Count, kind.Group(t.Name)}
		res.Total += t.Count
	}
	// Kronologisk rækkefølge, og kun perioder med fortidsminder.
	for _, name := range period.All {
		if n := periods[name]; n > 0 {
			res.Periods = append(res.Periods, apiCount{name, n})
		}
	}
	if !updated.IsZero() {
		updated = updated.UTC()
		res.UpdatedAt = &updated
	}
	apiWrite(w, res)
}

func parseInt(raw string, fallback, limit int) (int, error) {
	if raw == "" {
		return fallback, nil
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n < 1 || n > limit {
		return 0, errBadFilter
	}
	return n, nil
}

func apiWrite(w http.ResponseWriter, v any) {
	body, err := json.Marshal(v)
	if err != nil {
		apiFail(w, http.StatusInternalServerError, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	if w.Header().Get("Cache-Control") == "" {
		w.Header().Set("Cache-Control", "public, max-age=300")
	}
	w.Write(body)
}

// apiFail svarer uden at afsløre fejlen, som i stedet kommer i loggen.
func apiFail(w http.ResponseWriter, status int, err error) {
	detail := map[int]string{
		http.StatusNotFound:   "Det, du leder efter, findes ikke.",
		http.StatusBadRequest: "Søgningen kunne ikke forstås.",
	}[status]
	if detail == "" {
		detail = "Der opstod en fejl. Prøv igen om lidt."
		if !errors.Is(err, context.Canceled) {
			slog.Error("api", "fejl", err)
		}
	}
	problem(w, status, detail)
}

// problem svarer med application/problem+json (RFC 9457).
func problem(w http.ResponseWriter, status int, detail string) {
	body, _ := json.Marshal(struct {
		Title  string `json:"title"`
		Status int    `json:"status"`
		Detail string `json:"detail"`
	}{http.StatusText(status), status, detail})
	w.Header().Del("Cache-Control")
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(status)
	w.Write(body)
}
