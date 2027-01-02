// Package web leverer frontenden og et JSON-API med fortidsminderne.
package web

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"html"
	"io/fs"
	"log/slog"
	"mime"
	"net/http"
	"path"
	"strconv"
	"strings"
	"time"

	"github.com/vestigiadk/findfortiden/internal/store"
)

// Frontenden bygges til dist med "npm run build" i frontend/.
//
//go:embed all:dist
var dist embed.FS

// Frontend er den byggede frontend, som er indlejret i programmet.
func Frontend() fs.FS {
	sub, err := fs.Sub(dist, "dist")
	if err != nil {
		panic(err)
	}
	return sub
}

const (
	pageSize    = 50
	maxQueryLen = 100
	maxPage     = 10000
	maxPeriods  = 10
	maxTypes    = 200
)

type Store interface {
	Search(ctx context.Context, f store.Filter, limit, offset int) ([]store.Monument, int, error)
	Groups(ctx context.Context, f store.Filter, limit, offset int) (gs []store.Group, groups, total int, err error)
	Get(ctx context.Context, id int) (store.Monument, error)
	Named(ctx context.Context, ids []int) (map[int]store.Named, error)
	WorthVisiting(ctx context.Context) (int, error)
	Extras(ctx context.Context, id int) (store.Extras, error)
	Points(ctx context.Context, f store.Filter) ([]store.Point, error)
	AllPoints(ctx context.Context) ([]byte, int64, error)
	Types(ctx context.Context) ([]store.TypeCount, error)
	Periods(ctx context.Context) (map[string]int, error)
	LastImport(ctx context.Context) (time.Time, error)
}

type server struct {
	db       Store
	frontend fs.FS
	index    string
	tiles    http.Handler // nil uden nøgle til Datafordeleren
	accounts Accounts
	codes    *limiter
}

const (
	siteTitle       = "Find Fortiden"
	frontTitle      = siteTitle + " – Danmarks fortidsminder"
	siteDescription = "Find Danmarks fortidsminder, fredede bygninger og kirker på kortet: gravhøje, runesten, slotte, møller og meget mere."
	metaStart       = "<!--meta-->"
	metaEnd         = "<!--/meta-->"
)

// New samler frontend og API. tiles sender kort fra Datafordeleren. Både tiles og accounts må være nil.
func New(db Store, frontend fs.FS, tiles http.Handler, accounts Accounts) (http.Handler, error) {
	index, err := fs.ReadFile(frontend, "index.html")
	if err != nil {
		return nil, fmt.Errorf("frontenden er ikke bygget, kør \"npm run build\" i frontend/: %w", err)
	}
	if !strings.Contains(string(index), metaStart) || !strings.Contains(string(index), metaEnd) {
		return nil, errors.New("index.html mangler markeringen af metadata")
	}
	s := &server{db: db, frontend: frontend, index: string(index), tiles: tiles, accounts: accounts, codes: newLimiter(maxCodesPerHour, time.Hour)}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", healthz)
	s.registerAPI(mux)
	mux.HandleFunc("GET /assets/", s.asset)
	for _, name := range []string{"favicon.svg", "favicon.png", "apple-touch-icon.png", "icon-192.png", "icon-512.png", "site.webmanifest", "licenses.txt", "sw.js"} {
		mux.HandleFunc("GET /"+name, s.asset)
	}
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, _ *http.Request) {
		s.page(w, http.StatusOK, frontTitle, siteDescription)
	})
	mux.HandleFunc("GET /om", func(w http.ResponseWriter, _ *http.Request) {
		s.page(w, http.StatusOK, "Om guiden – "+siteTitle, siteDescription)
	})
	mux.HandleFunc("GET /fortidsminde/{id}", s.monument)
	mux.HandleFunc("GET /", func(w http.ResponseWriter, _ *http.Request) {
		s.page(w, http.StatusNotFound, "Siden findes ikke – "+siteTitle, siteDescription)
	})
	return secure(redirectHost(mux)), nil
}

const canonicalHost = "findfortiden.dk"

// Andre adresser, der viser guiden. Den sidste var guidens første adresse.
var otherHosts = map[string]bool{"www." + canonicalHost: true, "fortidsminder.vestigia.dk": true}

// redirectHost samler siderne på én adresse, så gamle links stadig virker. API'et
// svarer fortsat på alle adresser, så faner, der allerede er åbne, ikke går i stykker.
func redirectHost(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if otherHosts[strings.ToLower(r.Host)] && !strings.HasPrefix(r.URL.Path, "/api/") {
			http.Redirect(w, r, "https://"+canonicalHost+r.URL.RequestURI(), http.StatusMovedPermanently)
			return
		}
		h.ServeHTTP(w, r)
	})
}

func secure(h http.Handler) http.Handler {
	const csp = "default-src 'self'; img-src 'self' data: blob:; " +
		"connect-src 'self' https://findfortiden-kort.s3.fr-par.scw.cloud; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; " +
		"object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", csp)
		// Browsere bruger kun https det næste år. Uden includeSubDomains, så andre underdomæner selv bestemmer.
		// Browsere ser bort fra headeren over http og rammes derfor ikke ved udvikling.
		w.Header().Set("Strict-Transport-Security", "max-age=31536000")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
		// Prototypen skal ikke i søgemaskiner. Bloker ikke også i robots.txt: så ser de ikke denne header.
		w.Header().Set("X-Robots-Tag", "noindex")
		h.ServeHTTP(w, r)
	})
}

// page sender frontendens index.html med sidens egen titel og beskrivelse, så
// delte links kan vises med indhold uden JavaScript.
func (s *server) page(w http.ResponseWriter, status int, title, description string) {
	before, rest, _ := strings.Cut(s.index, metaStart)
	_, after, _ := strings.Cut(rest, metaEnd)
	t, d := html.EscapeString(title), html.EscapeString(description)
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.WriteHeader(status)
	fmt.Fprintf(w, `%s<title>%s</title><meta name="description" content="%s"><meta property="og:title" content="%s"><meta property="og:description" content="%s"><meta property="og:type" content="website"><meta property="og:locale" content="da_DK">%s`,
		before, t, d, t, d, after)
}

func (s *server) monument(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 32)
	var m store.Monument
	if err != nil {
		err = store.ErrNotFound
	} else {
		m, err = s.db.Get(r.Context(), int(id))
	}
	switch {
	case errors.Is(err, store.ErrNotFound):
		s.page(w, http.StatusNotFound, "Fortidsmindet findes ikke – "+siteTitle, siteDescription)
	case err != nil:
		// Siden kan stadig vises. Frontenden henter selv data og viser fejlen.
		slog.Error("forespørgsel", "fejl", err)
		s.page(w, http.StatusOK, frontTitle, siteDescription)
	case m.Church:
		s.page(w, http.StatusOK, fmt.Sprintf("%s – %s", m.Name, siteTitle),
			fmt.Sprintf("%s. Se placeringen på kortet, og find andre steder i nærheden.", m.Type))
	case m.Visit != "":
		s.page(w, http.StatusOK, fmt.Sprintf("%s – %s", m.Name, siteTitle),
			fmt.Sprintf("Fredet bygning. %s. Se placeringen på kortet, og find andre steder i nærheden.", m.Dating))
	default:
		s.page(w, http.StatusOK, fmt.Sprintf("%s, %s – %s", m.Name, strings.ToLower(m.Type), siteTitle),
			fmt.Sprintf("%s. Datering: %s. Se placeringen på kortet, og find andre fortidsminder i nærheden.", m.Type, m.Dating))
	}
}

// asset sender en fil fra frontenden, helst i en udgave, der er komprimeret ved bygningen.
func (s *server) asset(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
	h := w.Header()
	h.Set("Vary", "Accept-Encoding")
	accepted := r.Header.Get("Accept-Encoding")
	for _, enc := range []struct{ name, ext string }{{"br", ".br"}, {"gzip", ".gz"}, {"", ""}} {
		if !strings.Contains(accepted, enc.name) {
			continue
		}
		body, err := fs.ReadFile(s.frontend, name+enc.ext)
		if err != nil {
			continue
		}
		if enc.name != "" {
			h.Set("Content-Encoding", enc.name)
		}
		h.Set("Content-Type", contentType(name))
		h.Set("Content-Length", strconv.Itoa(len(body)))
		h.Set("Cache-Control", "public, max-age=3600")
		if strings.HasPrefix(name, "assets/") {
			// Filnavnet indeholder en hash af indholdet.
			h.Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		w.Write(body)
		return
	}
	http.NotFound(w, r)
}

func contentType(name string) string {
	if t := mime.TypeByExtension(path.Ext(name)); t != "" {
		return t
	}
	// Containeren har ingen liste over filtyper.
	return map[string]string{".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".webmanifest": "application/manifest+json"}[path.Ext(name)]
}
