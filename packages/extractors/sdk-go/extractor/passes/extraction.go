package passes

import (
	"encoding/json"
	"fmt"

	"github.com/githubnext/projections/packages/extractors/sdk-go/extractor"
)

// drawn is e normalized, failing for a relationship to an entity it doesn't draw: well formed, as the runner reads it.
func drawn(e extractor.Extraction) (extractor.Extraction, error) {
	e, err := extractor.Normalize(e)
	if err != nil {
		return e, err
	}
	entities := map[string]bool{}
	for _, entity := range e.Entities {
		entities[entity.ID] = true
	}
	for _, relationship := range e.Relationships {
		if !entities[relationship.From] || !entities[relationship.To] {
			return e, fmt.Errorf("Relationship %s has an endpoint not drawn by the extraction", relationship.ID)
		}
	}
	return e, nil
}

// snapshot is a copy of e that shares no slice or map with it, read back from the protocol's JSON.
func snapshot(e extractor.Extraction) (extractor.Extraction, error) {
	text, err := json.Marshal(e)
	if err != nil {
		return e, err
	}
	var copied extractor.Extraction
	if err := json.Unmarshal(text, &copied); err != nil {
		return e, err
	}
	copied.Schema = e.Schema
	return copied, nil
}

// canonical is v's canonical JSON text, failing for a value that has none, such as one holding NaN.
func canonical(v any) (string, error) {
	text, err := extractor.CanonicalJSON(v)
	if err != nil {
		return "", err
	}
	return string(text), nil
}

// schema is e's schema, the default when it names none.
func schema(e extractor.Extraction) string {
	if e.Schema == "" {
		return extractor.DefaultSchema
	}
	return e.Schema
}

func ids(e extractor.Extraction) []string {
	var out []string
	for _, entity := range e.Entities {
		out = append(out, entity.ID)
	}
	for _, relationship := range e.Relationships {
		out = append(out, relationship.ID)
	}
	return out
}
