package passes

import (
	"encoding/json"
	"errors"
	"fmt"
	"reflect"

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
	return e, identities(e)
}

// identities fails for a previous ID the extraction can't mean: one of its current IDs, or one that both an entity and a
// relationship claim. Items of one collection may claim one previous ID, a split.
func identities(e extractor.Extraction) error {
	current := map[string]bool{}
	for _, id := range ids(e) {
		current[id] = true
	}
	claims := map[string]string{}
	claim := func(collection string, previous []string) error {
		for _, id := range previous {
			if claimed, ok := claims[id]; current[id] || ok && claimed != collection {
				text, _ := extractor.CanonicalJSON(id)
				return errors.New(say(messageExtensionAmbiguousPreviousId, "id", string(text)))
			}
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

// snapshot is a copy of e that shares no slice, map or pointer with it, each value keeping its Go type (a []string in
// Data stays one), so neither run can change what Preserve compares. It fails for what JSON can't hold, such as a cycle.
func snapshot(e extractor.Extraction) (extractor.Extraction, error) {
	if _, err := json.Marshal(e); err != nil {
		return e, err
	}
	return deepCopy(reflect.ValueOf(e)).Interface().(extractor.Extraction), nil
}

// deepCopy is v with every map, slice, array, pointer and interface it holds copied, and its exported struct fields too.
func deepCopy(v reflect.Value) reflect.Value {
	switch v.Kind() {
	case reflect.Interface, reflect.Pointer, reflect.Map, reflect.Slice:
		if v.IsNil() {
			return v
		}
	}
	out := reflect.New(v.Type()).Elem()
	switch v.Kind() {
	case reflect.Interface:
		out.Set(deepCopy(v.Elem()))
	case reflect.Pointer:
		copied := reflect.New(v.Type().Elem())
		copied.Elem().Set(deepCopy(v.Elem()))
		out.Set(copied)
	case reflect.Map:
		out.Set(reflect.MakeMap(v.Type()))
		for entry := v.MapRange(); entry.Next(); {
			out.SetMapIndex(entry.Key(), deepCopy(entry.Value()))
		}
	case reflect.Slice:
		out.Set(reflect.MakeSlice(v.Type(), v.Len(), v.Len()))
		for i := range v.Len() {
			out.Index(i).Set(deepCopy(v.Index(i)))
		}
	case reflect.Array:
		for i := range v.Len() {
			out.Index(i).Set(deepCopy(v.Index(i)))
		}
	case reflect.Struct:
		out.Set(v)
		for i := range v.NumField() {
			if out.Field(i).CanSet() {
				out.Field(i).Set(deepCopy(v.Field(i)))
			}
		}
	default:
		out.Set(v)
	}
	return out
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

// detached is a copy of an item that shares nothing with the extractions Preserve returns, for an Equivalent to read.
func detached(item any) any {
	return deepCopy(reflect.ValueOf(item)).Interface()
}
