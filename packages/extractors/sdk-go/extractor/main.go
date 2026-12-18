package extractor

import (
	"errors"
	"fmt"
	"os"
	"strings"
	"unicode"
)

// Main runs an extractor: it reads the request on stdin, calls extract, adds what the subject checks found and the
// warnings it reported ([Request.Finish]) and writes the extraction to stdout. When any of it fails it writes the
// failure report to stdout, so the runner names the failure rather than a line of stderr: the one extract returned
// ([Fail]), else one whose summary is the error's own message. Then it writes "error: " and the message to stderr, the
// run's log, and exits with status 1. Call it from your main function:
//
//	func main() { extractor.Main(extract) }
func Main(extract func(*Request) (Extraction, error)) {
	request, err := run(extract)
	if err != nil {
		_, _ = os.Stdout.Write(FailureReport(failedOf(err), request))
		fmt.Fprintf(os.Stderr, "error: %v\n", err)
		os.Exit(1)
	}
}

// bounded is text cut to at most maxSummaryChars characters, with an ellipsis. A cut inside a word keeps none of that
// word: a URL cut before its @host would keep credentials no redaction can recognise.
func bounded(text string) string {
	characters := []rune(text)
	if len(characters) <= maxSummaryChars {
		return text
	}
	end := maxSummaryChars
	for end > 0 && !unicode.IsSpace(characters[end]) {
		end--
	}
	return strings.TrimRightFunc(string(characters[:end]), unicode.IsSpace) + "…"
}

// failedOf is the failure err reports: the [Failed] it wraps, else one whose summary is its message (the messages of
// the errors it wraps included, as Go writes them) cut to maxSummaryChars characters, or the shared words for an error
// that says nothing.
func failedOf(err error) *Failed {
	var failed *Failed
	if errors.As(err, &failed) {
		return failed
	}
	summary := strings.TrimSpace(err.Error())
	if summary == "" {
		summary = messageExtractorFailed
	}
	return &Failed{Summary: bounded(summary)}
}

func run(extract func(*Request) (Extraction, error)) (*Request, error) {
	request, err := ReadRequest(os.Stdin)
	if err != nil {
		return nil, err
	}
	extraction, err := extract(request)
	if err != nil {
		return request, err
	}
	if extraction, err = request.Finish(extraction); err != nil {
		return request, err
	}
	_, err = Result(extraction)
	return request, err
}
