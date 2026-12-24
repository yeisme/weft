package format

type Skipped map[string]int

func (s *Skipped) Add(name string) {
	ext := Ext(name)
	if ext == "" {
		ext = "(none)"
	}
	s.Count(ext, 1)
}

func (s *Skipped) Count(ext string, count int) {
	if *s == nil {
		*s = Skipped{}
	}
	if len(*s) < 10 || (*s)[ext] > 0 {
		(*s)[ext] += count
	}
}
