package passes

import (
	"errors"
	"slices"

	"github.com/githubnext/projections/packages/extractors/sdk-go/extractor"
)

// Composition is what Preserve found: both extractions, normalized, and the IDs of the items the extension adds, in
// order.
type Composition struct {
	BuiltIn    extractor.Extraction
	Extraction extractor.Extraction
	Added      []string
}

// Equivalent reports whether an extension's item (an extractor.Entity or extractor.Relationship) is the built-in's,
// for a built-in that documents an exception to exact preservation.
type Equivalent func(before, after any) bool

// Preserve runs builtIn and extend (twice), each a fresh extraction of the same input, and fails unless the extension
// builds on the built-in rather than changing what it finds: it keeps every built-in item unchanged (or, with
// equivalent, equivalent), keeps its schema, draws the same extraction when run again, and draws a well-formed one
// (extractor.Normalize).
func Preserve(builtIn, extend func() (extractor.Extraction, error), equivalent Equivalent) (Composition, error) {
	before, err := builtIn()
	if err != nil {
		return Composition{}, err
	}
	extended, err := extend()
	if err != nil {
		return Composition{}, err
	}
	if schema(before) != schema(extended) {
		return Composition{}, errors.New(messageExtensionChangedSchema)
	}
	if before, err = extractor.Normalize(before); err != nil {
		return Composition{}, err
	}
	if extended, err = extractor.Normalize(extended); err != nil {
		return Composition{}, err
	}
	again, err := extend()
	if err != nil {
		return Composition{}, err
	}
	if again, err = extractor.Normalize(again); err != nil {
		return Composition{}, err
	}
	if !same(again, extended) {
		return Composition{}, errors.New(messageExtensionNotDeterministic)
	}
	if err := preserved(before, extended, equivalent); err != nil {
		return Composition{}, err
	}
	existing := map[string]bool{}
	for _, id := range ids(before) {
		existing[id] = true
	}
	added := []string{}
	for _, id := range ids(extended) {
		if !existing[id] {
			added = append(added, id)
		}
	}
	slices.Sort(added)
	return Composition{BuiltIn: before, Extraction: extended, Added: added}, nil
}

// schema is e's schema, the default when it names none.
func schema(e extractor.Extraction) string {
	if e.Schema == "" {
		return extractor.DefaultSchema
	}
	return e.Schema
}

// preserved fails for the first built-in item the extension lost or changed.
func preserved(before, after extractor.Extraction, equivalent Equivalent) error {
	entities := map[string]extractor.Entity{}
	for _, entity := range after.Entities {
		entities[entity.ID] = entity
	}
	for _, entity := range before.Entities {
		found, ok := entities[entity.ID]
		if err := kept(entity.ID, entity, found, ok, equivalent); err != nil {
			return err
		}
	}
	relationships := map[string]extractor.Relationship{}
	for _, relationship := range after.Relationships {
		relationships[relationship.ID] = relationship
	}
	for _, relationship := range before.Relationships {
		found, ok := relationships[relationship.ID]
		if err := kept(relationship.ID, relationship, found, ok, equivalent); err != nil {
			return err
		}
	}
	return nil
}

// kept fails unless the extension kept the built-in's item, unchanged or equivalent.
func kept(id string, before, after any, found bool, equivalent Equivalent) error {
	if !found {
		return errors.New(say(messageExtensionLostItem, "id", id))
	}
	if !same(before, after) && (equivalent == nil || !equivalent(before, after)) {
		return errors.New(say(messageExtensionChangedItem, "id", id))
	}
	return nil
}

// same reports whether a and b have one canonical JSON text.
func same(a, b any) bool {
	left, errLeft := extractor.CanonicalJSON(a)
	right, errRight := extractor.CanonicalJSON(b)
	return errLeft == nil && errRight == nil && string(left) == string(right)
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
