package web

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/vestigiadk/findfortiden/internal/store"
	"github.com/vestigiadk/findfortiden/internal/wfs"
)

type fake struct {
	all    []byte
	err    error
	allErr error
	filter store.Filter
}

var one = store.Monument{ID: 1, Name: "<b>Kraghøi</b>", Type: "Rundhøj", Dating: "Neolitikum", Period: "Stenalder", Museum: "Moesgård Museum", Attraction: "national", Sign: true, SourceURL: "https://kulturarv.slks.dk/lokaliteter/1", Lon: 8.55, Lat: 56.88}

func (f *fake) Search(_ context.Context, fl store.Filter, _, offset int) ([]store.Monument, int, error) {
	f.filter = fl
	if offset > 0 {
		return nil, 120, f.err
	}
	return []store.Monument{one}, 120, f.err
}
func (f *fake) Groups(_ context.Context, fl store.Filter, _, _ int) ([]store.Group, int, int, error) {
	f.filter = fl
	return []store.Group{{Monument: one, GroupID: 1, Count: 6, Types: []string{"Langhøj", "Rundhøj"}, Periods: []string{"Stenalder"}, AnySign: true}}, 80, 120, f.err
}
func (f *fake) Named(context.Context, []int) (map[int]store.Named, error) {
	return map[int]store.Named{1: {Name: one.Name, Type: one.Type}}, f.err
}
func (f *fake) Get(_ context.Context, id int) (store.Monument, error) {
	if id == 3 {
		b := one
		b.Name, b.Visit, b.Dating = "Møllen", "inside", "Opført 1700"
		return b, f.err
	}
	if id == 4 {
		c := one
		c.Name, c.Type, c.Dating, c.Church = "Hover Kirke", "Kirkebygning", "Historisk tid", true
		return c, f.err
	}
	if id != 1 {
		return store.Monument{}, store.ErrNotFound
	}
	return one, f.err
}
func (f *fake) Extras(context.Context, int) (store.Extras, error) {
	near := &wfs.Facility{Distance: 120, Lon: 8.55, Lat: 56.88, Wheelchair: "yes"}
	return store.Extras{
		Articles: []wfs.Article{{Title: "Kraghøj", URL: "https://trap.lex.dk/Kraghøj"}},
		Access:   &wfs.Access{Parking: near, Toilet: near, WheelchairToilet: near, Site: &wfs.Site{Name: "Kraghøj", Wheelchair: "no"}},
		Building: &wfs.Building{Municipality: "Skive", Address: "Vej 1", Home: true},
		Church:   &wfs.Church{Municipality: "Vejle", Website: "https://sogn.dk/hover"},
	}, f.err
}
func (f *fake) Points(context.Context, store.Filter) ([]store.Point, error) {
	return []store.Point{{ID: 1, Name: one.Name, Attraction: "world", Sign: true, Group: 7, Visit: "outside", Church: true, Lon: 8.123456789, Lat: 56}}, f.err
}
func (f *fake) Periods(context.Context) (map[string]int, error) {
	return map[string]int{"Middelalder": 2, "Stenalder": 1}, f.err
}
func (f *fake) WorthVisiting(context.Context) (int, error)       { return 1, f.err }
func (f *fake) AllPoints(context.Context) ([]byte, int64, error) { return f.all, 7, f.allErr }
func (f *fake) Types(context.Context) ([]store.TypeCount, error) {
	return []store.TypeCount{{Name: "Rundhøj", Count: 1}}, f.err
}
func (f *fake) LastImport(context.Context) (time.Time, error) { return time.Time{}, f.err }

var frontend = fstest.MapFS{
	"index.html":         {Data: []byte("<head><!--meta-->standardtitel<!--/meta--></head><body>app</body>")},
	"favicon.svg":        {Data: []byte("<svg/>")},
	"site.webmanifest":   {Data: []byte("{}")},
	"licenses.txt":       {Data: []byte("MIT")},
	"assets/app-1.js":    {Data: []byte("js")},
	"assets/app-1.js.br": {Data: []byte("jsbr")},
	"assets/app-1.js.gz": {Data: []byte("jsgzip")},
}

func get(t *testing.T, db Store, path string) *httptest.ResponseRecorder {
	t.Helper()
	h, err := New(db, frontend, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
	return w
}

func TestStatus(t *testing.T) {
	for path, want := range map[string]int{
		"/": 200, "/?q=x": 200, "/om": 200, "/healthz": 200, "/fortidsminde/1": 200, "/assets/app-1.js": 200, "/favicon.svg": 200, "/site.webmanifest": 200, "/licenses.txt": 200,
		"/fortidsminde/2": 404, "/fortidsminde/x": 404, "/fortidsminde/99999999999": 404, "/findes-ikke": 404,
		"/assets/findes-ikke.js": 404, "/assets/../index.html": 307, "/assets/": 404, "/index.html": 404,
	} {
		w := get(t, &fake{}, path)
		if w.Code != want {
			t.Errorf("%s: fik %d, ventede %d", path, w.Code, want)
		}
		if got := w.Header().Get("Strict-Transport-Security"); got != "max-age=31536000" {
			t.Errorf("%s: Strict-Transport-Security er %q", path, got)
		}
		if got := w.Header().Get("X-Robots-Tag"); got != "noindex" {
			t.Errorf("%s: X-Robots-Tag er %q", path, got)
		}
	}
}

func TestMonumentPageHasEscapedMetadata(t *testing.T) {
	body := get(t, &fake{}, "/fortidsminde/1").Body.String()
	if strings.Contains(body, "<b>Kraghøi") || !strings.Contains(body, "<title>&lt;b&gt;Kraghøi&lt;/b&gt;, rundhøj") {
		t.Errorf("forkert titel: %s", body)
	}
	if strings.Contains(body, "standardtitel") || !strings.HasSuffix(body, "<body>app</body>") {
		t.Errorf("siden er ikke sat rigtigt sammen: %s", body)
	}
}

func TestDatabaseErrorIsHidden(t *testing.T) {
	db := &fake{err: errors.New("hemmelig detalje")}
	for path, want := range map[string]int{"/": 200, "/healthz": 200, "/fortidsminde/1": 200} {
		if w := get(t, db, path); w.Code != want || strings.Contains(w.Body.String(), "hemmelig") {
			t.Errorf("%s: fik %d: %s", path, w.Code, w.Body)
		}
	}
}

func TestAssetEncoding(t *testing.T) {
	h, err := New(&fake{}, frontend, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	for accept, want := range map[string]string{"gzip, br": "br", "gzip": "gzip", "": ""} {
		r := httptest.NewRequest(http.MethodGet, "/assets/app-1.js", nil)
		r.Header.Set("Accept-Encoding", accept)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Header().Get("Content-Encoding") != want || w.Body.String() != "js"+want || !strings.Contains(w.Header().Get("Content-Type"), "javascript") {
			t.Errorf("%q gav %v: %s", accept, w.Header(), w.Body)
		}
	}
}

func TestMissingFrontend(t *testing.T) {
	if _, err := New(&fake{}, fstest.MapFS{}, nil, nil); err == nil {
		t.Error("ventede en fejl uden bygget frontend")
	}
}

func TestPoints(t *testing.T) {
	w := get(t, &fake{}, "/api/v1/monuments.geojson")
	var fc struct {
		Features []struct {
			Geometry struct{ Coordinates []float64 }
		}
	}
	if err := json.Unmarshal(w.Body.Bytes(), &fc); err != nil || len(fc.Features) != 1 || fc.Features[0].Geometry.Coordinates[0] != 8.12346 {
		t.Fatalf("uventet svar (%v): %s", err, w.Body)
	}
}

func TestStoredPoints(t *testing.T) {
	request := func(db *fake, path, encoding, etag string) *httptest.ResponseRecorder {
		h, err := New(db, frontend, nil, nil)
		if err != nil {
			t.Fatal(err)
		}
		r := httptest.NewRequest(http.MethodGet, path, nil)
		r.Header.Set("Accept-Encoding", encoding)
		r.Header.Set("If-None-Match", etag)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	db := &fake{all: []byte("gemt")}
	w := request(db, "/api/v1/monuments.geojson", "gzip", "")
	if w.Code != 200 || w.Body.String() != "gemt" || w.Header().Get("Content-Encoding") != "gzip" {
		t.Errorf("gemte punkter blev ikke brugt: %d %v", w.Code, w.Header())
	}
	if w := request(db, "/api/v1/monuments.geojson", "gzip", w.Header().Get("ETag")); w.Code != 304 || w.Body.Len() != 0 {
		t.Errorf("kendt ETag gav %d", w.Code)
	}
	for name, w := range map[string]*httptest.ResponseRecorder{
		"filter":    request(db, "/api/v1/monuments.geojson?q=x", "gzip", ""),
		"uden gzip": request(db, "/api/v1/monuments.geojson", "", ""),
		"ikke gemt": request(&fake{}, "/api/v1/monuments.geojson", "gzip", ""),
		"læsefejl":  request(&fake{all: []byte("gemt"), allErr: errors.New("mangler")}, "/api/v1/monuments.geojson", "gzip", ""),
	} {
		if w.Code != 200 || w.Body.String() == "gemt" || w.Header().Get("ETag") != "" {
			t.Errorf("%s: skulle beregne punkterne, fik %d", name, w.Code)
		}
	}
}

func TestOtherHostsRedirect(t *testing.T) {
	h, err := New(&fake{}, frontend, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct{ host, path, want string }{
		{"fortidsminder.vestigia.dk", "/fortidsminde/1?type=Bro+og+vej", "https://findfortiden.dk/fortidsminde/1?type=Bro+og+vej"},
		{"www.findfortiden.dk", "/", "https://findfortiden.dk/"},
		{"www.findfortiden.dk", "//evil.example/", "https://findfortiden.dk//evil.example/"},
		{"fortidsminder.vestigia.dk", "/api/v1/meta", ""},
		{"findfortiden.dk", "/", ""},
		{"127.0.0.1:8080", "/", ""},
	} {
		r := httptest.NewRequest(http.MethodGet, "http://"+c.host+"/", nil)
		r.URL.Path, r.URL.RawQuery, _ = strings.Cut(c.path, "?")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		want := http.StatusOK
		if c.want != "" {
			want = http.StatusMovedPermanently
		}
		if got := w.Header().Get("Location"); w.Code != want || got != c.want {
			t.Errorf("%s%s: fik %d til %q, ventede %d til %q", c.host, c.path, w.Code, got, want, c.want)
		}
	}
}

func TestChurchPageHasItsOwnMetadata(t *testing.T) {
	body := get(t, &fake{}, "/fortidsminde/4").Body.String()
	if !strings.Contains(body, "<title>Hover Kirke – Find Fortiden</title>") || !strings.Contains(body, "Kirkebygning. Se placeringen") {
		t.Errorf("forkert titel: %s", body)
	}
}

func TestBuildingPageHasItsOwnMetadata(t *testing.T) {
	body := get(t, &fake{}, "/fortidsminde/3").Body.String()
	if !strings.Contains(body, "<title>Møllen – Find Fortiden</title>") || !strings.Contains(body, "Fredet bygning. Opført 1700.") {
		t.Errorf("forkert titel: %s", body)
	}
}
