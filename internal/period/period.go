// Package period samler registerets detaljerede dateringer i få hovedperioder.
package period

import (
	"regexp"
	"strconv"
	"strings"
)

const (
	Stone      = "Stenalder"
	Bronze     = "Bronzealder"
	Iron       = "Jernalder"
	Viking     = "Vikingetid"
	Middle     = "Middelalder"
	Modern     = "Nyere tid"
	Prehistory = "Oldtid, uspecificeret"
	Historic   = "Historisk tid, uspecificeret"
	Undated    = "Udateret"
	Other      = "Anden datering"
)

// All er hovedperioderne i den rækkefølge, de vises.
var All = []string{Stone, Bronze, Iron, Viking, Middle, Modern, Prehistory, Historic, Undated, Other}

// Rækkefølgen er vigtig: "Yngre Jernalder (Germansk jernalder og Vikingetid)"
// skal ramme jernalder og ikke vikingetid.
var rules = []struct{ needle, period string }{
	{"jernalder", Iron},
	{"bronzealder", Bronze},
	{"vikingetid", Viking},
	{"stenalder", Stone},
	{"neolit", Stone},
	{"mesolit", Stone},
	{"palæolit", Stone},
	{"kultur", Stone}, // tragtbæger-, enkeltgravs-, ertebølle- og maglemosekultur m.fl.
	{"middelalder", Middle},
	{"nyere tid", Modern},
	{"efterreformatorisk", Modern},
	{"enevælde", Modern},
	{"industrialisering", Modern},
	{"verdenskrig", Modern},
	{"mellemkrigstid", Modern},
	{"mellemskrigstid", Modern}, // registerets egen stavemåde
	{"velfærdsstat", Modern},
	{"oldtid", Prehistory},
	{"historisk tid", Historic},
	{"byggeår ukendt", Historic},
	{"udateret", Undated},
}

// built er byggeåret i dateringen af en fredet bygning, se internal/building.
var built = regexp.MustCompile(`opført (\d{4})$`)

// Of returnerer hovedperioden for en datering fra registeret.
func Of(dating string) string {
	d := strings.ToLower(strings.TrimSpace(dating))
	if d == "" {
		return Undated
	}
	if m := built.FindStringSubmatch(d); m != nil {
		if year, _ := strconv.Atoi(m[1]); year < 1536 {
			return Middle
		}
		return Modern
	}
	for _, r := range rules {
		if strings.Contains(d, r.needle) {
			return r.period
		}
	}
	return Other
}
