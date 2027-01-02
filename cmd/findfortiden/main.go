// Kommandoen findfortiden importerer data og kører webserveren.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/vestigiadk/findfortiden/internal/access"
	"github.com/vestigiadk/findfortiden/internal/account"
	"github.com/vestigiadk/findfortiden/internal/attraction"
	"github.com/vestigiadk/findfortiden/internal/building"
	"github.com/vestigiadk/findfortiden/internal/church"
	"github.com/vestigiadk/findfortiden/internal/lex"
	"github.com/vestigiadk/findfortiden/internal/museum"
	"github.com/vestigiadk/findfortiden/internal/store"
	"github.com/vestigiadk/findfortiden/internal/tiles"
	"github.com/vestigiadk/findfortiden/internal/web"
	"github.com/vestigiadk/findfortiden/internal/wfs"
)

const (
	defaultMin = 30000
	// Normalt får cirka 18.000 en artikel. Langt færre tyder på en fejl hos kilden.
	minLinked = 15000
	// Normalt er cirka 2.600 seværdigheder eller har et skilt.
	minMarked = 2000
	// 1.172 fredede bygninger er godkendt i internal/building/approved.csv.
	minBuildings = 1000
	// Listen i internal/church har knap 2.500.
	minChurches = 2400
	// Under 10 minutter, så svaret når frem, før en planlagt opgave giver op.
	importTimeout = 9 * time.Minute
	uploadTimeout = 2 * time.Minute
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:]); err != nil {
		slog.Error("afsluttet med fejl", "fejl", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string) error {
	cmd := "serve"
	if len(args) > 0 {
		cmd, args = args[0], args[1:]
	}
	switch cmd {
	case "fetch":
		return fetch(ctx, args)
	case "serve", "serve-import", "import":
	default:
		return fmt.Errorf("ukendt kommando %q (brug serve, import, serve-import eller fetch)", cmd)
	}
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		return errors.New("miljøvariablen DATABASE_URL mangler")
	}
	db, err := store.Open(ctx, dsn)
	if err != nil {
		return fmt.Errorf("ugyldig DATABASE_URL: %w", err)
	}
	defer db.Close()

	switch cmd {
	case "serve":
		var maps http.Handler
		if key := os.Getenv("DATAFORDELER_API_KEY"); key != "" {
			maps = tiles.New(tiles.DefaultURL, key)
		} else {
			slog.Warn("DATAFORDELER_API_KEY mangler, så guiden viser kun OpenStreetMap")
		}
		accounts, stop, err := openAccounts(ctx)
		if err != nil {
			return err
		}
		defer stop()
		handler, err := web.New(db, web.Frontend(), maps, accounts)
		if err != nil {
			return err
		}
		return serve(ctx, handler, 10*time.Second, 30*time.Second)
	case "serve-import":
		return serve(ctx, web.NewImport(func(ctx context.Context, ms []wfs.Monument) (int, error) {
			return importAll(ctx, db, ms, wfs.DefaultURL, defaultMin)
		}), uploadTimeout, uploadTimeout+importTimeout+30*time.Second)
	default: // import
		fs := flag.NewFlagSet("import", flag.ContinueOnError)
		source := fs.String("url", wfs.DefaultURL, "WFS-tjenestens adresse")
		minCount := fs.Int("min", defaultMin, "afvis importen, hvis den har færre poster")
		if err := fs.Parse(args); err != nil {
			return err
		}
		_, err := importAll(ctx, db, nil, *source, *minCount)
		return err
	}
}

// openAccounts slår konti til, hvis ACCOUNTS_DATABASE_URL er sat. Brugerne ligger i deres
// egen database, så importen ikke har adgang til dem.
func openAccounts(ctx context.Context) (web.Accounts, func(), error) {
	dsn := os.Getenv("ACCOUNTS_DATABASE_URL")
	if dsn == "" {
		return nil, func() {}, nil
	}
	var mailer account.Mailer
	if os.Getenv("ACCOUNTS_MAIL") == "log" {
		mailer = account.Log{}
	} else {
		m := account.Lettermint{URL: account.LettermintURL, Token: os.Getenv("MAIL_TOKEN"), From: os.Getenv("MAIL_FROM")}
		if m.Token == "" || m.From == "" {
			return nil, nil, errors.New("konti kræver MAIL_TOKEN og MAIL_FROM, eller ACCOUNTS_MAIL=log til udvikling")
		}
		mailer = m
	}
	pool, err := store.Connect(ctx, dsn)
	if err != nil {
		return nil, nil, fmt.Errorf("ugyldig ACCOUNTS_DATABASE_URL: %w", err)
	}
	service := account.New(pool, mailer)
	if code := os.Getenv("REVIEW_CODE"); code != "" {
		if err := service.AllowReview(code); err != nil {
			pool.Close()
			return nil, nil, fmt.Errorf("REVIEW_CODE: %w", err)
		}
		slog.Warn("testkontoen kan logge ind med en fast kode", "adresse", account.ReviewEmail)
	}
	if err := service.DeleteAgain(os.Getenv("DELETED_ACCOUNTS")); err != nil {
		pool.Close()
		return nil, nil, fmt.Errorf("DELETED_ACCOUNTS: %w", err)
	}
	go service.PurgeHourly(ctx)
	return service, pool.Close, nil
}

// fetch skriver datasættet til stdout og bruger ikke databasen, så data kan
// hentes ét sted og importeres et andet med PUT /import.
func fetch(ctx context.Context, args []string) error {
	fs := flag.NewFlagSet("fetch", flag.ContinueOnError)
	source := fs.String("url", wfs.DefaultURL, "WFS-tjenestens adresse")
	if err := fs.Parse(args); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, importTimeout)
	defer cancel()
	ms, err := collect(ctx, *source)
	if err != nil {
		return err
	}
	if err := wfs.Write(os.Stdout, ms); err != nil {
		return err
	}
	slog.Info("hentning færdig", "antal", len(ms))
	return nil
}

// collect henter fortidsminder og fredede bygninger, finder artikler om dem og tilføjer kirkerne. Den fejler, hvis en af
// kilderne svigter, så importen ikke sletter links, der findes i forvejen.
func collect(ctx context.Context, source string) ([]wfs.Monument, error) {
	client := &http.Client{Timeout: 2 * time.Minute}
	ms, err := wfs.Client{URL: source, HTTP: client}.Fetch(ctx)
	if err != nil {
		return nil, err
	}
	museums := make([]string, len(ms))
	for i, m := range ms {
		museums[i] = m.Museum
	}
	if unknown := museum.Unknown(museums); len(unknown) > 0 {
		slog.Warn("museer mangler i internal/museum/museums.csv", "navne", unknown)
	}
	marks, err := attraction.Client{URL: attraction.DefaultURL, HTTP: client, Pause: time.Second, Min: minMarked}.Fetch(ctx)
	if err != nil {
		return nil, fmt.Errorf("seværdigheder: %w", err)
	}
	slog.Info("seværdigheder og skilte fundet", "fortidsminder", attraction.Link(ms, marks))
	places, err := lex.Client{URL: lex.DefaultURL, HTTP: client, Pause: 300 * time.Millisecond}.Fetch(ctx)
	if err != nil {
		return nil, fmt.Errorf("artikler: %w", err)
	}
	linked, err := lex.Link(ms, places)
	if err != nil {
		return nil, fmt.Errorf("artikler: %w", err)
	}
	if source == wfs.DefaultURL && linked < minLinked {
		return nil, fmt.Errorf("artikler: kun %d fortidsminder fik et link, ventede mindst %d", linked, minLinked)
	}
	slog.Info("artikler fundet", "fortidsminder", linked)
	buildings, err := building.Client{URL: building.DefaultURL, HTTP: client}.Fetch(ctx)
	if err != nil {
		return nil, fmt.Errorf("fredede bygninger: %w", err)
	}
	slog.Info("fredede bygninger fundet", "steder", len(buildings))
	ms = append(append(ms, buildings...), church.All()...)
	osm, err := access.FetchOSM(ctx, client, access.OSMURL)
	if err != nil {
		return nil, fmt.Errorf("OpenStreetMap: %w", err)
	}
	geofa, err := access.FetchGeoFA(ctx, client, access.GeoFAURL)
	if err != nil {
		return nil, fmt.Errorf("GeoFA: %w", err)
	}
	access.Link(ms, append(osm, geofa...))
	slog.Info("faciliteter fundet", "osm", len(osm), "geofa", len(geofa))
	return ms, nil
}

// importAll importerer ms eller henter fra source, hvis ms er nil.
func importAll(ctx context.Context, db *store.Store, ms []wfs.Monument, source string, minCount int) (int, error) {
	ctx, cancel := context.WithTimeout(ctx, importTimeout)
	defer cancel()
	if err := db.Migrate(ctx); err != nil {
		return 0, err
	}
	if ms == nil {
		var err error
		if ms, err = collect(ctx, source); err != nil {
			return 0, err
		}
	}
	// En anden kilde er til udvikling og kan være et lille udsnit.
	if source == wfs.DefaultURL {
		if err := wfs.Check(ms, minMarked, minLinked, minBuildings, minChurches); err != nil {
			return 0, err
		}
	}
	if err := db.Replace(ctx, ms, minCount); err != nil {
		return 0, err
	}
	slog.Info("import færdig", "antal", len(ms))
	return len(ms), nil
}

func serve(ctx context.Context, handler http.Handler, readTimeout, writeTimeout time.Duration) error {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	srv := &http.Server{
		Addr: net.JoinHostPort(os.Getenv("HOST"), port), Handler: handler,
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: readTimeout,
		WriteTimeout: writeTimeout, IdleTimeout: 2 * time.Minute,
	}
	failed := make(chan error, 1)
	go func() { failed <- srv.ListenAndServe() }()
	slog.Info("lytter", "adresse", srv.Addr)
	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		return srv.Shutdown(shutdown)
	}
}
