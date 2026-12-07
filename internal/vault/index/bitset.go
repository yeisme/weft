package index

import (
	"math/bits"
	"sort"
)

type bitset struct{ words []uint64 }

func newBitset(capacity int) *bitset { return &bitset{words: make([]uint64, (capacity+63)/64)} }

func (b *bitset) set(ord uint32) {
	if w := int(ord >> 6); w >= len(b.words) {
		nw := make([]uint64, w+1)
		copy(nw, b.words)
		b.words = nw
	}
	b.words[ord>>6] |= 1 << (ord & 63)
}

func (b *bitset) clear(ord uint32) {
	if w := int(ord >> 6); w < len(b.words) {
		b.words[w] &^= 1 << (ord & 63)
	}
}

func (b *bitset) has(ord uint32) bool {
	w := int(ord >> 6)
	return w < len(b.words) && (b.words[w]&(1<<(ord&63))) != 0
}

func (b *bitset) clone(words int) *bitset {
	out := &bitset{words: make([]uint64, max(words, len(b.words)))}
	copy(out.words, b.words)
	return out
}

func (b *bitset) count() int {
	n := 0
	for _, w := range b.words {
		n += bits.OnesCount64(w)
	}
	return n
}

func (b *bitset) andWith(o *bitset) {
	if o == nil {
		clear(b.words)
		return
	}
	n := min(len(b.words), len(o.words))
	for i := 0; i < n; i++ {
		b.words[i] &= o.words[i]
	}
	clear(b.words[n:])
}

func (b *bitset) orWith(o *bitset) {
	if o == nil {
		return
	}
	if len(o.words) > len(b.words) {
		nw := make([]uint64, len(o.words))
		copy(nw, b.words)
		b.words = nw
	}
	for i, w := range o.words {
		b.words[i] |= w
	}
}

func (b *bitset) andNotWith(o *bitset) {
	if o == nil {
		return
	}
	for i, n := 0, min(len(b.words), len(o.words)); i < n; i++ {
		b.words[i] &^= o.words[i]
	}
}

func (b *bitset) forEach(fn func(ord uint32)) {
	for wi, w := range b.words {
		for base := uint32(wi << 6); w != 0; w &= w - 1 {
			fn(base + uint32(bits.TrailingZeros64(w)))
		}
	}
}

const sparseUpgradeCap = 128

type posting struct {
	sparse []uint32
	bits   *bitset
}

func (p *posting) add(ord uint32) {
	if p.bits != nil {
		p.bits.set(ord)
		return
	}
	i := sort.Search(len(p.sparse), func(i int) bool { return p.sparse[i] >= ord })
	if i < len(p.sparse) && p.sparse[i] == ord {
		return
	}
	if len(p.sparse) >= sparseUpgradeCap {
		bs := newBitset(int(max(ord, p.sparse[len(p.sparse)-1])) + 1)
		for _, v := range p.sparse {
			bs.set(v)
		}
		bs.set(ord)
		p.bits, p.sparse = bs, nil
		return
	}
	p.sparse = append(p.sparse, 0)
	copy(p.sparse[i+1:], p.sparse[i:])
	p.sparse[i] = ord
}

func (p *posting) remove(ord uint32) {
	if p.bits != nil {
		p.bits.clear(ord)
		return
	}
	if i := sort.Search(len(p.sparse), func(i int) bool { return p.sparse[i] >= ord }); i < len(p.sparse) && p.sparse[i] == ord {
		p.sparse = append(p.sparse[:i], p.sparse[i+1:]...)
	}
}

func (p *posting) toBitset(words int) *bitset {
	if p == nil {
		return &bitset{words: make([]uint64, words)}
	}
	if p.bits != nil {
		return p.bits.clone(words)
	}
	bs := &bitset{words: make([]uint64, words)}
	for _, ord := range p.sparse {
		bs.set(ord)
	}
	return bs
}

func (p *posting) intersectInto(dst *bitset) {
	if p == nil {
		clear(dst.words)
		return
	}
	if p.bits != nil {
		dst.andWith(p.bits)
		return
	}
	out := make([]uint64, len(dst.words))
	for _, ord := range p.sparse {
		if dst.has(ord) {
			out[ord>>6] |= 1 << (ord & 63)
		}
	}
	dst.words = out
}
