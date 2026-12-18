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

// confident fails for an item the schema rejects though its Go types allow it: a confidence it lacks, or evidence
// without a kind or a source, or located at a line before 1 or a negative column.
func confident(e extractor.Extraction) error {
	check := func(id string, confidence extractor.Confidence, evidence []extractor.Evidence) error {
		switch confidence {
		case "", extractor.Authoritative, extractor.Derived, extractor.Inferred:
		default:
			return fmt.Errorf("Item %s has confidence %q, not authoritative, derived or inferred", id, confidence)
		}
		for _, found := range evidence {
			if err := evident(id, found); err != nil {
				return err
			}
		}
		return nil
	}
	for _, entity := range e.Entities {
		if err := check(entity.ID, entity.Confidence, entity.Evidence); err != nil {
			return err
		}
	}
	for _, relationship := range e.Relationships {
		if err := check(relationship.ID, relationship.Confidence, relationship.Evidence); err != nil {
			return err
		}
	}
	return nil
}

// evident fails for evidence the schema rejects: without a kind or a source, or at a line before 1 or a negative
// column.
func evident(id string, found extractor.Evidence) error {
	if found.Kind == "" || found.Source == "" {
		return fmt.Errorf("Item %s has evidence without a kind or a source", id)
	}
	if found.Location != nil && (found.Location.Line < 1 || found.Location.Column < 0) {
		return fmt.Errorf("Item %s has evidence at line %d, column %d: lines and columns count from 1", id, found.Location.Line, found.Location.Column)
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
