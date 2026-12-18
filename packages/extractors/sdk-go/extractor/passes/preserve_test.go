package passes

import (
	"math"
	"strings"
	"testing"

	"github.com/githubnext/projections/packages/extractors/sdk-go/extractor"
)

func service(id string, data map[string]any) extractor.Entity {
	return extractor.Entity{ID: id, Kind: "service", Label: id, Data: data}
}

func TestPreserveRejectsABuiltInWithADanglingRelationship(t *testing.T) {
	builtIn := func() (extractor.Extraction, error) {
		return extractor.Extraction{
			Entities:      []extractor.Entity{service("api", nil)},
			Relationships: []extractor.Relationship{{ID: "calls:api->db", Kind: "calls", From: "api", To: "db"}},
		}, nil
	}
	extend := func() (extractor.Extraction, error) {
		e, _ := builtIn()
		e.Entities = append(e.Entities, service("db", nil))
		return e, nil
	}
	_, err := Preserve(builtIn, extend, nil)
	if err == nil || !strings.Contains(err.Error(), "calls:api->db") {
		t.Fatalf("Preserve = %v, want the built-in's dangling relationship", err)
	}
}

func TestPreserveComparesWithTheBuiltInAsItWas(t *testing.T) {
	shared := map[string]any{"owner": "payments"}
	builtIn := func() (extractor.Extraction, error) {
		return extractor.Extraction{Entities: []extractor.Entity{service("api", shared)}}, nil
	}
	extend := func() (extractor.Extraction, error) {
		shared["owner"] = "billing"
		return extractor.Extraction{Entities: []extractor.Entity{service("api", shared)}}, nil
	}
	sameKind := func(before, after any) bool {
		was, now := before.(extractor.Entity), after.(extractor.Entity)
		return was.Kind == now.Kind && was.Data["owner"] == now.Data["owner"]
	}
	_, err := Preserve(builtIn, extend, sameKind)
	if err == nil || err.Error() != say(messageExtensionChangedItem, "id", "api") {
		t.Fatalf("Preserve = %v, want the changed item", err)
	}
}

func TestPreserveRejectsAnAddedItemWithNoCanonicalJSON(t *testing.T) {
	builtIn := func() (extractor.Extraction, error) { return extractor.Extraction{}, nil }
	extend := func() (extractor.Extraction, error) {
		return extractor.Extraction{Entities: []extractor.Entity{service("api", map[string]any{"load": math.NaN()})}}, nil
	}
	if _, err := Preserve(builtIn, extend, nil); err == nil {
		t.Fatal("Preserve accepted an extension whose item has no canonical JSON")
	}
}

func TestPreserveKeepsEachValuesGoType(t *testing.T) {
	builtIn := func() (extractor.Extraction, error) {
		return extractor.Extraction{
			Entities: []extractor.Entity{service("api", map[string]any{"tags": []string{"public"}})},
			Metadata: map[string]any{"reaches": map[string]any{"api": []string{"SQL database"}}},
		}, nil
	}
	found, err := Preserve(builtIn, builtIn, nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range []extractor.Extraction{found.BuiltIn, found.Extraction} {
		if tags, ok := e.Entities[0].Data["tags"].([]string); !ok || tags[0] != "public" {
			t.Errorf("tags are %#v", e.Entities[0].Data["tags"])
		}
		reaches, _ := e.Metadata["reaches"].(map[string]any)
		if got, ok := reaches["api"].([]string); !ok || got[0] != "SQL database" {
			t.Errorf("reaches are %#v", e.Metadata["reaches"])
		}
	}
}
