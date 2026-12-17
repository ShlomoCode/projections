package passes

import (
	"encoding/json"
	"errors"
	"fmt"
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
// equivalent, equivalent), keeps its schema, draws the same extraction when run again, and both draw a well-formed one
// (extractor.Normalize, with every relationship's endpoints drawn).
func Preserve(builtIn, extend func() (extractor.Extraction, error), equivalent Equivalent) (Composition, error) {
	before, err := builtIn()
	if err != nil {
		return Composition{}, err
	}
	if before, err = drawn(before); err != nil {
		return Composition{}, err
	}
	// The built-in's extraction as it was, a copy sharing nothing with its run, which the extension could change.
	if before, err = snapshot(before); err != nil {
		return Composition{}, err
	}
	kept := map[string]string{}
	for _, entity := range before.Entities {
		if kept[entity.ID], err = canonical(entity); err != nil {
			return Composition{}, err
		}
	}
	for _, relationship := range before.Relationships {
		if kept[relationship.ID], err = canonical(relationship); err != nil {
			return Composition{}, err
		}
	}
	extended, err := extend()
	if err != nil {
		return Composition{}, err
	}
	if schema(before) != schema(extended) {
		return Composition{}, errors.New(messageExtensionChangedSchema)
	}
	if extended, err = drawn(extended); err != nil {
		return Composition{}, err
	}
	// The extension's first run as it was, before the second could change what the two runs share.
	first, err := canonical(extended)
	if err != nil {
		return Composition{}, err
	}
	again, err := extend()
	if err != nil {
		return Composition{}, err
	}
	if again, err = drawn(again); err != nil {
		return Composition{}, err
	}
	second, err := canonical(again)
	if err != nil {
		return Composition{}, err
	}
	if second != first {
		return Composition{}, errors.New(messageExtensionNotDeterministic)
	}
	if err := preserved(before, extended, kept, equivalent); err != nil {
		return Composition{}, err
	}
	added := []string{}
	for _, id := range ids(extended) {
		if _, ok := kept[id]; !ok {
			added = append(added, id)
		}
	}
	slices.Sort(added)
	return Composition{BuiltIn: before, Extraction: extended, Added: added}, nil
}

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

// preserved fails for the first built-in item the extension lost or changed: changed from kept, each item as the
// built-in drew it.
func preserved(before, after extractor.Extraction, kept map[string]string, equivalent Equivalent) error {
	entities := map[string]extractor.Entity{}
	for _, entity := range after.Entities {
		entities[entity.ID] = entity
	}
	for _, entity := range before.Entities {
		found, ok := entities[entity.ID]
		if err := check(entity.ID, kept[entity.ID], entity, found, ok, equivalent); err != nil {
			return err
		}
	}
	relationships := map[string]extractor.Relationship{}
	for _, relationship := range after.Relationships {
		relationships[relationship.ID] = relationship
	}
	for _, relationship := range before.Relationships {
		found, ok := relationships[relationship.ID]
		if err := check(relationship.ID, kept[relationship.ID], relationship, found, ok, equivalent); err != nil {
			return err
		}
	}
	return nil
}

// check fails unless the extension kept the built-in's item, as it was (was, its canonical text) or equivalent.
func check(id, was string, before, after any, found bool, equivalent Equivalent) error {
	if !found {
		return errors.New(say(messageExtensionLostItem, "id", id))
	}
	now, err := canonical(after)
	if err != nil {
		return err
	}
	if now != was && (equivalent == nil || !equivalent(before, after)) {
		return errors.New(say(messageExtensionChangedItem, "id", id))
	}
	return nil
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
