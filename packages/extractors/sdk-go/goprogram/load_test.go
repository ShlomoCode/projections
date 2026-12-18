package goprogram

import (
	"errors"
	"strings"
	"testing"

	"github.com/githubnext/projections/packages/extractors/sdk-go/extractor"
)

// The compiler quotes the source: the log names every problem, but the failure an extractor reports is its own words,
// with the first problem as its first error.
func TestPackagesThatDontTypeCheckReportTheLoadersWords(t *testing.T) {
	err := error(&loadError{problems: []string{`./broken.go:3:17: cannot use "many" as int value`, "./other.go:1:1: x"}})
	if !strings.Contains(err.Error(), "./other.go:1:1: x") {
		t.Errorf("the log lacks a problem: %s", err)
	}
	var failed *extractor.Failed
	if !errors.As(err, &failed) || failed.Summary != "Go package loading/type checking failed" {
		t.Fatalf("reported %+v", failed)
	}
	if failed.First == nil || !strings.Contains(failed.First.Message, "broken.go") {
		t.Errorf("the first error is %+v", failed.First)
	}
}
