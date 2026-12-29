package workpage

import (
	"html"
	"strings"
	"unicode"
)

// A formula is written in TeX. The page has no engine to set it, so the common signs are turned into letters and the
// raised and lowered parts into tags. What is not known loses its backslash and stays readable.

var signs = map[string]string{
	"alpha": "α", "beta": "β", "gamma": "γ", "delta": "δ", "epsilon": "ε", "varepsilon": "ε", "zeta": "ζ", "eta": "η", "theta": "θ", "iota": "ι",
	"kappa": "κ", "lambda": "λ", "mu": "μ", "nu": "ν", "xi": "ξ", "pi": "π", "rho": "ρ", "sigma": "σ", "tau": "τ", "phi": "φ", "varphi": "φ", "chi": "χ",
	"psi": "ψ", "omega": "ω", "Gamma": "Γ", "Delta": "Δ", "Theta": "Θ", "Lambda": "Λ", "Xi": "Ξ", "Pi": "Π", "Sigma": "Σ", "Phi": "Φ", "Psi": "Ψ", "Omega": "Ω",
	"cdot": "·", "times": "×", "div": "÷", "pm": "±", "mp": "∓", "leq": "≤", "le": "≤", "geq": "≥", "ge": "≥", "neq": "≠", "ne": "≠", "approx": "≈", "equiv": "≡",
	"sim": "∼", "propto": "∝", "infty": "∞", "partial": "∂", "nabla": "∇", "sum": "∑", "prod": "∏", "int": "∫", "oint": "∮", "in": "∈", "notin": "∉",
	"subset": "⊂", "subseteq": "⊆", "cup": "∪", "cap": "∩", "emptyset": "∅", "forall": "∀", "exists": "∃", "neg": "¬", "land": "∧", "lor": "∨",
	"to": "→", "rightarrow": "→", "Rightarrow": "⇒", "leftarrow": "←", "leftrightarrow": "↔", "iff": "⇔", "implies": "⇒", "ldots": "…", "cdots": "⋯", "dots": "…",
	"degree": "°", "circ": "∘", "prime": "′", "langle": "⟨", "rangle": "⟩", "hbar": "ℏ", "ell": "ℓ",
	",": " ", ";": " ", ":": " ", "!": "", " ": " ", "quad": "  ", "qquad": "   ", "\\": "\n", "{": "{", "}": "}", "%": "%", "$": "$", "&": "&", "#": "#", "_": "_", "|": "‖",
}

// upright are the names that are words, not products of letters.
const upright = " sin cos tan cot sec csc log ln exp lim max min sup inf det dim ker gcd arg "

type tex struct {
	src []rune
	at  int
}

func setFormula(src string) string {
	t := &tex{src: []rune(src)}
	return strings.TrimSpace(t.until(0))
}

func (t *tex) until(end rune) string {
	var b strings.Builder
	for t.at < len(t.src) {
		if end != 0 && t.src[t.at] == end {
			t.at++
			break
		}
		b.WriteString(t.one())
	}
	return b.String()
}

// one is the next thing: a group, a sign with what belongs to it, or a letter.
func (t *tex) one() string {
	r := t.src[t.at]
	t.at++
	switch {
	case r == '{':
		return t.until('}')
	case r == '}', r == '&':
		return ""
	case r == '^':
		return "<sup>" + t.part() + "</sup>"
	case r == '_':
		return "<sub>" + t.part() + "</sub>"
	case r == '\\':
		return t.command()
	case unicode.IsLetter(r) && r < 128:
		return "<i>" + string(r) + "</i>"
	}
	return html.EscapeString(string(r))
}

func (t *tex) part() string {
	for t.at < len(t.src) && t.src[t.at] == ' ' {
		t.at++
	}
	if t.at == len(t.src) {
		return ""
	}
	return t.one()
}

func (t *tex) command() string {
	from := t.at
	for t.at < len(t.src) && unicode.IsLetter(t.src[t.at]) {
		t.at++
	}
	if t.at == from && t.at < len(t.src) {
		t.at++
	}
	name := string(t.src[from:t.at])
	switch name {
	case "frac", "dfrac", "tfrac":
		over, under := t.part(), t.part()
		return grouped(over) + "/" + grouped(under)
	case "sqrt":
		return "√" + grouped(t.part())
	case "text", "mathrm", "operatorname", "textbf", "mathbf", "mathbb", "mathcal", "mathit":
		return strings.NewReplacer("<i>", "", "</i>", "").Replace(t.part())
	case "left", "right", "big", "Big", "bigl", "bigr", "displaystyle", "limits", "nonumber":
		return ""
	case "begin", "end":
		t.part()
		return ""
	}
	if sign, ok := signs[name]; ok {
		return html.EscapeString(sign)
	}
	if strings.Contains(upright, " "+name+" ") {
		return name + " "
	}
	return html.EscapeString(name)
}

// grouped puts brackets around what is more than one thing, so that a + b / c does not come out of (a + b) / c.
func grouped(s string) string {
	bare := strings.NewReplacer("<i>", "", "</i>", "").Replace(s)
	if len([]rune(bare)) > 1 && strings.ContainsAny(bare, " +-−=/·×") {
		return "(" + s + ")"
	}
	return s
}
