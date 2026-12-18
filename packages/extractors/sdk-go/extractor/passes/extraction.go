package passes

import (
	"errors"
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
	if err := confident(e); err != nil {
		return e, err
	}
	return e, identities(e)
}

// confident fails for an item whose confidence isn't one the schema has: Confidence is a string, so a Go extraction can
// hold another.
func confident(e extractor.Extraction) error {
	check := func(id string, confidence extractor.Confidence) error {
		switch confidence {
		case "", extractor.Authoritative, extractor.Derived, extractor.Inferred:
			return nil
		}
		return fmt.Errorf("Item %s has confidence %q, not authoritative, derived or inferred", id, confidence)
	}
	for _, entity := range e.Entities {
		if err := check(entity.ID, entity.Confidence); err != nil {
			return err
		}
	}
	for _, relationship := range e.Relationships {
		if err := check(relationship.ID, relationship.Confidence); err != nil {
			return err
		}
	}
	return nil
}

// identities fails for a previous ID the extraction can't mean: one of its current IDs, one an item claims twice, or one
// that both an entity and a relationship claim. Items of one collection may claim one previous ID, a split.
func identities(e extractor.Extraction) error {
	current := map[string]bool{}
	for _, id := range ids(e) {
		current[id] = true
	}
	claims := map[string]string{}
	claim := func(collection string, previous []string) error {
		own := map[string]bool{}
		for _, id := range previous {
			if claimed, ok := claims[id]; current[id] || own[id] || ok && claimed != collection {
				text, _ := extractor.CanonicalJSON(id)
				return errors.New(say(messageExtensionAmbiguousPreviousId, "id", string(text)))
			}
			own[id] = true
			claims[id] = collection
		}
		return nil
	}
	for _, entity := range e.Entities {
		if err := claim("entities", entity.PreviousIDs); err != nil {
			return err
		}
	}
	for _, relationship := range e.Relationships {
		if err := claim("relationships", relationship.PreviousIDs); err != nil {
			return err
		}
	}
	return nil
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
