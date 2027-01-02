package store

import (
	"testing"

	"github.com/vestigiadk/findfortiden/internal/wfs"
)

func TestChurches(t *testing.T) {
	s := testStore(t)
	if err := s.Replace(t.Context(), []wfs.Monument{
		{ID: 1, Name: "Hover Kirke", Type: "Kirke", Dating: "Middelalder", X: 550000, Y: 6200000, Sign: true},
		{ID: 2, Name: "Hover Kirke", Type: "Kirke eller kloster", Dating: "Opført 1500", X: 550010, Y: 6200000, Visit: wfs.Inside, Building: &wfs.Building{}},
		{ID: 3, Name: "Hover Kirke", Type: "Kirkebygning", Dating: "Historisk tid", X: 550020, Y: 6200000, Church: &wfs.Church{Municipality: "Vejle"}},
		{ID: 4, Name: "Ny Kirke", Type: "Rundkirke", Dating: "Historisk tid", X: 560000, Y: 6200000, Church: &wfs.Church{}},
	}, 1); err != nil {
		t.Fatal(err)
	}
	for name, c := range map[string]struct {
		f    Filter
		want int
	}{
		"alle":                  {Filter{}, 4},
		"kun fortidsminder":     {Filter{Register: Monuments}, 1},
		"kun bygninger":         {Filter{Register: Buildings}, 1},
		"kun kirker":            {Filter{Register: Churches}, 2},
		"værd at besøge":        {Filter{WorthVisiting: true}, 4},
		"kirker værd at besøge": {Filter{WorthVisiting: true, Register: Churches}, 2},
		"kommune":               {Filter{Query: "vejle"}, 1},
		"type i flertal":        {Filter{Query: "rundkirker"}, 1},
		"historisk tid":         {Filter{Periods: []string{"Historisk tid, uspecificeret"}, Register: Churches}, 2},
	} {
		if ms, total, err := s.Search(t.Context(), c.f, 10, 0); err != nil || total != c.want || c.f.Register == Churches && !ms[0].Church {
			t.Errorf("%s: fik %d, ventede %d (fejl %v)", name, total, c.want, err)
		}
	}
	if n, err := s.WorthVisiting(t.Context()); err != nil || n != 4 {
		t.Errorf("fik %d værd at besøge (fejl %v)", n, err)
	}
	// Den samme kirke kan stå i flere registre, men må ikke samles i én gruppe.
	if _, groups, _, err := s.Groups(t.Context(), Filter{}, 10, 0); err != nil || groups != 4 {
		t.Errorf("fik %d grupper (fejl %v)", groups, err)
	}
	if e, err := s.Extras(t.Context(), 3); err != nil || e.Church == nil || e.Church.Municipality != "Vejle" || e.Building != nil {
		t.Errorf("fik %+v (fejl %v)", e, err)
	}
	if ps, err := s.Points(t.Context(), Filter{}); err != nil || len(ps) != 4 || ps[0].Church || ps[1].Church || !ps[2].Church {
		t.Errorf("fik %+v (fejl %v)", ps, err)
	}
}
