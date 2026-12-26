package research

import (
	"errors"
	"testing"

	"github.com/yeisme/weft/internal/domain"
)

func TestModelProblemsAreSaidInWords(t *testing.T) {
	zh, en := wordsFor("zh-CN"), wordsFor("en")
	for said, want := range map[string]string{
		"API Error: 400 Gateway: refused by policy (HTTP 400, policy_blocked, request id 2fb85279-037e)": "模型没有回答：Gateway: refused by policy",
		"the model is overloaded (try later)": "模型没有回答：the model is overloaded (try later)",
	} {
		if got := zh.modelProblem(errors.New(said)); got != want {
			t.Errorf("%q, want %q", got, want)
		}
	}
	if got := en.modelProblem(errors.New("API Error: no credit")); got != "The model did not answer: no credit" {
		t.Errorf("%q", got)
	}
}

func TestARefusedAddressIsNamedAsPeopleSayIt(t *testing.T) {
	refused := domain.NewError(domain.ErrForbiddenOrigin, "blocked")
	var got *domain.APIError
	if !errors.As(wordsFor("zh-CN").badAddress("http://192.168.1.1/admin/", refused), &got) || got.Message != "192.168.1.1/admin 在本机或内网里，Weft 只打开公开的网页" {
		t.Errorf("%v", got)
	}
}
