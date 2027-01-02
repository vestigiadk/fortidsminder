package church

import (
	"net/url"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/vestigiadk/findfortiden/internal/kind"
	"github.com/vestigiadk/findfortiden/internal/period"
	"github.com/vestigiadk/findfortiden/internal/wfs"
)

var dating = regexp.MustCompile(`^(Historisk tid|Middelalder|Opført (1[5-9]|20)\d\d)$`)

func TestList(t *testing.T) {
	all := All()
	if len(all) < 2400 {
		t.Fatalf("kun %d kirker", len(all))
	}
	seen, articles := map[int]bool{}, map[string]string{}
	periods, websites := map[string]int{}, 0
	for _, m := range all {
		if seen[m.ID] {
			t.Errorf("%s er med to gange", m.SiteNo)
		}
		seen[m.ID] = true
		if m.Name == "" || kind.Group(m.Type) != kind.Churches {
			t.Errorf("%s: navn %q, type %q", m.SiteNo, m.Name, m.Type)
		}
		if m.X < 430000 || m.X > 910000 || m.Y < 6020000 || m.Y > 6420000 {
			t.Errorf("%s ligger uden for Danmark: %f, %f", m.Name, m.X, m.Y)
		}
		if p := period.Of(m.Dating); !dating.MatchString(m.Dating) || p != period.Historic && p != period.Middle && p != period.Modern {
			t.Errorf("%s: %q giver perioden %q", m.Name, m.Dating, p)
		}
		periods[period.Of(m.Dating)]++
		if w := m.Church.Website; w != "" {
			if u, err := url.Parse(w); err != nil || u.Scheme != "https" && u.Scheme != "http" || !strings.Contains(u.Host, ".") || strings.ContainsAny(w, " \t") {
				t.Errorf("%s: ugyldigt websted %q", m.Name, w)
			}
			websites++
		}
		for _, a := range m.Articles {
			if other, ok := articles[a.URL]; ok {
				t.Errorf("%s og %s har samme link: %s", other, m.Name, a.URL)
			}
			articles[a.URL] = m.Name
		}
	}
	if periods[period.Middle] < 1400 || periods[period.Modern] < 450 || websites < 2000 {
		t.Errorf("for få oplysninger: %v, %d websteder", periods, websites)
	}
}

func TestChurch(t *testing.T) {
	all := All()
	i := slices.IndexFunc(all, func(m wfs.Monument) bool { return m.SiteNo == "Q175647" })
	if i < 0 {
		t.Fatal("Bjernede Kirke mangler")
	}
	m := all[i]
	if m.ID != 1_500_175_647 || m.Name != "Bjernede Kirke" || m.Type != "Rundkirke" || m.Church.Municipality != "Sorø" ||
		m.Dating != "Middelalder" || m.Church.Website == "" {
		t.Errorf("fik %+v %+v", m, m.Church)
	}
	want := []wfs.Article{
		{Title: "Bjernede Kirke", URL: "https://danmarkskirker.natmus.dk/Home/GetChurch/15098"},
		{Title: "Bjernede Kirke", URL: "https://lex.dk/Bjernede_Kirke"},
	}
	if !slices.Equal(m.Articles, want) {
		t.Errorf("fik %v", m.Articles)
	}
}
