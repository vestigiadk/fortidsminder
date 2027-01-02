package church

import (
	"slices"
	"testing"

	"github.com/vestigiadk/findfortiden/internal/kind"
	"github.com/vestigiadk/findfortiden/internal/period"
	"github.com/vestigiadk/findfortiden/internal/wfs"
)

func TestList(t *testing.T) {
	all := All()
	if len(all) < 2400 {
		t.Fatalf("kun %d kirker", len(all))
	}
	seen, articles := map[int]bool{}, map[string]string{}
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
		if p := period.Of(m.Dating); p != period.Historic {
			t.Errorf("%s: %q giver perioden %q", m.Name, m.Dating, p)
		}
		for _, a := range m.Articles {
			if other, ok := articles[a.URL]; ok {
				t.Errorf("%s og %s har samme link: %s", other, m.Name, a.URL)
			}
			articles[a.URL] = m.Name
		}
	}
}

func TestChurch(t *testing.T) {
	all := All()
	i := slices.IndexFunc(all, func(m wfs.Monument) bool { return m.SiteNo == "Q175647" })
	if i < 0 {
		t.Fatal("Bjernede Kirke mangler")
	}
	m := all[i]
	if m.ID != 1_500_175_647 || m.Name != "Bjernede Kirke" || m.Type != "Rundkirke" || m.Church.Municipality != "Sorø" {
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

func TestCathedrals(t *testing.T) {
	got := map[string]int{}
	for _, m := range All() {
		if m.Attraction == "" {
			continue
		}
		got[m.Attraction]++
		if m.Type != "Domkirke" || (m.Attraction == "world") != (m.Name == "Roskilde Domkirke") {
			t.Errorf("%s (%s) er %q", m.Name, m.Type, m.Attraction)
		}
	}
	if got["world"] != 1 || got["national"] != 10 {
		t.Errorf("fik %v", got)
	}
}
