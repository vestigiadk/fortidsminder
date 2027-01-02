package building

import (
	"fmt"
	"maps"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/vestigiadk/findfortiden/internal/kind"
	"github.com/vestigiadk/findfortiden/internal/wfs"
)

func TestApprovedList(t *testing.T) {
	if len(approved) < 1000 {
		t.Fatalf("kun %d godkendte steder", len(approved))
	}
	for id, e := range approved {
		if kind.Group(e.kind) != kind.Buildings {
			t.Errorf("sag %d: %q er ikke en type i kind.Buildings", id, e.kind)
		}
	}
}

const layerHead = `<wfs:FeatureCollection xmlns:wfs="w" xmlns:fb="f" xmlns:gml="g">`

func member(layer string, id int, name, address, year string, x int) string {
	return fmt.Sprintf(`<wfs:member><fb:%[1]s><gml:boundedBy><gml:Envelope><gml:lowerCorner>%[6]d 6200000</gml:lowerCorner><gml:upperCorner>%[6]d 6200000</gml:upperCorner></gml:Envelope></gml:boundedBy>`+
		`<fb:sag_id>%[2]d</fb:sag_id><fb:sag_navn>%[3]s</fb:sag_navn><fb:adresse>%[4]s</fb:adresse><fb:kommune>Testkøbing</fb:kommune><fb:bbr_opfoerelsesaar>%[5]s</fb:bbr_opfoerelsesaar><fb:url>https://kulturarv.slks.dk/sager/%[2]d</fb:url></fb:%[1]s></wfs:member>`,
		layer, id, name, address, year, x)
}

func TestFetch(t *testing.T) {
	before := approved
	defer func() { approved = before }()
	approved = map[int]entry{5: {kind: "Mølle", visit: wfs.Inside}, 6: {kind: "Herregård", visit: wfs.Outside, home: true, x: 1, y: 2}}
	for id := 100; id < 120; id++ {
		approved[id] = entry{kind: "Fyr", visit: wfs.Outside}
	}
	var filters []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, layerHead)
		if f := r.URL.Query().Get("FILTER"); f != "" {
			filters = append(filters, f)
			fmt.Fprint(w, member(areas, 119, "Fyret", "", "", 500))
		} else {
			fmt.Fprint(w, member(buildings, 5, "Møllen", "Vej 1", "1700", 100), member(buildings, 5, "Møllen", "Vej 1", "1000", 110), member(buildings, 5, "Møllen", "Vej 1", "1650", 190))
			fmt.Fprint(w, member(buildings, 6, "Godset", "Allé 1", "1500", 100), member(buildings, 7, "Et privat hjem", "Vej 2", "1900", 100))
			for id := 100; id < 119; id++ {
				fmt.Fprint(w, member(buildings, id, "Fyret", "Vej", "1900", 100))
			}
		}
		fmt.Fprint(w, `</wfs:FeatureCollection>`)
	}))
	defer srv.Close()
	ms, err := Client{srv.URL, srv.Client()}.Fetch(t.Context())
	if err != nil || len(ms) != 22 {
		t.Fatalf("fik %d steder, fejl %v", len(ms), err)
	}
	mill, manor, light := ms[0], ms[1], ms[21]
	if mill.ID != firstID+5 || mill.X != 110 || mill.Dating != "Ældste del opført 1650" || mill.Building.Address != "Vej 1" || mill.Visit != wfs.Inside {
		t.Errorf("møllen er forkert: %+v %+v", mill, mill.Building)
	}
	// Et hjem har hverken adresse eller registerets eget punkt.
	if manor.X != 1 || manor.Y != 2 || manor.Building.Address != "" || !manor.Building.Home || manor.Dating != "Opført 1500" {
		t.Errorf("godset er forkert: %+v %+v", manor, manor.Building)
	}
	if light.Name != "Fyret, Testkøbing" || light.X != 500 || light.Dating != "Byggeår ukendt" {
		t.Errorf("fyret uden bygning er forkert: %+v", light)
	}
	if len(filters) != 1 || !strings.Contains(filters[0], "<Literal>119</Literal>") || strings.Contains(filters[0], "<Or>") {
		t.Errorf("forkert filter: %v", filters)
	}
	for _, m := range ms {
		if m.Name == "Et privat hjem" {
			t.Error("en sag, der ikke er godkendt, er med")
		}
	}

	for _, id := range slices.Sorted(maps.Keys(approved))[:3] {
		approved[id+5000] = approved[id]
	}
	if _, err := (Client{srv.URL, srv.Client()}).Fetch(t.Context()); err == nil {
		t.Error("et svar uden mange af stederne blev godtaget")
	}
}

func TestParseRejectsBadResponses(t *testing.T) {
	for name, body := range map[string]string{
		"fejlrapport": `<ows:ExceptionReport xmlns:ows="o"/>`,
		"html":        `<html></html>`,
		"afkortet":    layerHead + member(buildings, 1, "A", "", "", 1),
		"position":    layerHead + `<fb:bygningsinfo_fredningssag/></wfs:FeatureCollection>`,
	} {
		if _, err := parse(strings.NewReader(body), buildings); err == nil {
			t.Errorf("%s: ventede en fejl", name)
		}
	}
}
