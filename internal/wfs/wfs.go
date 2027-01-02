// Package wfs henter beskyttede fortidsminder fra Slots- og Kulturstyrelsens WFS.
package wfs

import (
	"context"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
)

const (
	DefaultURL = "https://kulturarv.slks.dk/api/ows/ff/wfs"
	// PageSize er det højeste antal poster, tjenesten leverer i ét svar.
	PageSize = 10000
	maxPages = 50
)

// Monument er en registrering, som den ser ud i WFS'en. X og Y er EPSG:25832.
type Monument struct {
	ID             int
	SiteNo         string
	ProtectionID   string
	Name           string
	Museum         string
	ProtectionZone bool
	Type           string
	Dating         string
	URL            string
	X, Y           float64
	// Resten kommer ikke fra WFS'en, men sættes på bagefter.
	Attraction string    `json:",omitempty"` // world, national, local eller tom
	Sign       bool      `json:",omitempty"` // skilt på stedet
	Articles   []Article `json:",omitempty"`
	Access     *Access   `json:",omitempty"`
	// Visit er kun sat for fredede bygninger: Inside eller Outside.
	Visit    string    `json:",omitempty"`
	Building *Building `json:",omitempty"`
	Church   *Church   `json:",omitempty"` // kun sat for kirker
}

// Om en fredet bygning kan besøges, eller om den kun kan ses udefra.
const (
	Inside  = "inside"
	Outside = "outside"
)

// Church er det, vi kun ved om kirker.
type Church struct {
	Municipality string `json:",omitempty"`
	Website      string `json:",omitempty"` // kirkens eget websted eller sognets side på sogn.dk
}

// Building er det, vi kun ved om fredede bygninger.
type Building struct {
	Municipality string `json:",omitempty"`
	Address      string `json:",omitempty"` // tom, hvis nogen bor der
	Home         bool   `json:",omitempty"`
}

// Article er et link til en artikel om fortidsmindet.
type Article struct{ Title, URL string }

// Access er det, vi ved om at besøge fortidsmindet. Felter uden værdi er ukendte,
// eller der er intet i nærheden.
type Access struct {
	Parking *Facility `json:",omitempty"`
	Toilet  *Facility `json:",omitempty"`
	// WheelchairToilet er kun sat, hvis det nærmeste toilet ikke er egnet til kørestol.
	WheelchairToilet *Facility `json:",omitempty"`
	Site             *Site     `json:",omitempty"`
}

// Facility er en parkeringsplads eller et toilet.
type Facility struct {
	Distance   int // meter i luftlinje
	Lon, Lat   float64
	Wheelchair string `json:",omitempty"` // yes, limited, no eller tom
}

// Site er kommunens vurdering af et formidlingssted ved fortidsmindet.
type Site struct{ Name, Wheelchair string }

type Client struct {
	URL      string
	HTTP     *http.Client
	PageSize int
}

// Fetch henter alle beskyttede fortidsminder side for side.
func (c Client) Fetch(ctx context.Context) ([]Monument, error) {
	size := c.PageSize
	if size == 0 {
		size = PageSize
	}
	var all []Monument
	for page := range maxPages {
		ms, err := c.fetchPage(ctx, page*size, size)
		if err != nil {
			return nil, fmt.Errorf("side %d: %w", page+1, err)
		}
		all = append(all, ms...)
		if len(ms) < size {
			return all, nil
		}
	}
	return nil, fmt.Errorf("mere end %d sider; stopper", maxPages)
}

func (c Client) fetchPage(ctx context.Context, start, size int) ([]Monument, error) {
	q := url.Values{
		"SERVICE": {"WFS"}, "VERSION": {"2.0.0"}, "REQUEST": {"GetFeature"},
		"TYPENAMES": {"ff:lokalitet_beskyttet"}, "sortBy": {"id"},
		"count": {strconv.Itoa(size)}, "startIndex": {strconv.Itoa(start)},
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
		return nil, fmt.Errorf("uventet HTTP-status %s", res.Status)
	}
	return Parse(res.Body)
}

type feature struct {
	ID             int    `xml:"id"`
	SiteNo         string `xml:"sted_lok_nr"`
	ProtectionID   string `xml:"beskyttelses_id"`
	Name           string `xml:"stednavn"`
	Museum         string `xml:"ansvarligt_museum"`
	ProtectionZone string `xml:"beskyttelseslinje"`
	Type           string `xml:"anlaeg_type"`
	Dating         string `xml:"datering_type"`
	URL            string `xml:"url"`
	Pos            string `xml:"geometri>Point>pos"`
}

// Parse læser et GML-svar. Fejlsvar kommer også med HTTP 200 og afvises her.
func Parse(r io.Reader) ([]Monument, error) {
	dec := xml.NewDecoder(r)
	var out []Monument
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
		case "lokalitet_beskyttet":
			var f feature
			if err := dec.DecodeElement(&f, &el); err != nil {
				return nil, err
			}
			m, err := f.monument()
			if err != nil {
				return nil, fmt.Errorf("lokalitet %d: %w", f.ID, err)
			}
			out = append(out, m)
		}
	}
}

func (f feature) monument() (Monument, error) {
	if f.ID <= 0 {
		return Monument{}, errors.New("mangler id")
	}
	xy := strings.Fields(f.Pos)
	if len(xy) != 2 {
		return Monument{}, fmt.Errorf("ugyldig position %q", f.Pos)
	}
	x, errX := strconv.ParseFloat(xy[0], 64)
	y, errY := strconv.ParseFloat(xy[1], 64)
	if err := errors.Join(errX, errY); err != nil {
		return Monument{}, err
	}
	clean := func(s string) string { return strings.Join(strings.Fields(s), " ") }
	return Monument{
		ID: f.ID, SiteNo: clean(f.SiteNo), ProtectionID: clean(f.ProtectionID),
		Name: clean(f.Name), Museum: clean(f.Museum), ProtectionZone: f.ProtectionZone == "JA",
		Type: clean(f.Type), Dating: clean(f.Dating), URL: clean(f.URL), X: x, Y: y,
	}, nil
}
