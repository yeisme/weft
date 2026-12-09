package sync

import (
	"maps"
	"reflect"
	"sort"
)

// A nil snapshot represents a deleted or previously absent entity.
func Merge(base, local, remote map[string]any) (map[string]any, []string) {
	if reflect.DeepEqual(local, remote) || reflect.DeepEqual(remote, base) {
		return maps.Clone(local), nil
	}
	if reflect.DeepEqual(local, base) {
		return maps.Clone(remote), nil
	}
	if local == nil || remote == nil {
		return maps.Clone(local), []string{"$deleted"}
	}
	out := maps.Clone(local)
	keys := map[string]bool{}
	for k := range base {
		keys[k] = true
	}
	for k := range remote {
		keys[k] = true
	}
	for k := range local {
		keys[k] = true
	}
	var conflicts []string
	for k := range keys {
		b, bok := base[k]
		l, lok := local[k]
		r, rok := remote[k]
		if rok == bok && reflect.DeepEqual(r, b) || rok == lok && reflect.DeepEqual(r, l) {
			continue
		}
		if lok != bok || !reflect.DeepEqual(l, b) {
			conflicts = append(conflicts, k)
			continue
		}
		if rok {
			out[k] = r
		} else {
			delete(out, k)
		}
	}
	sort.Strings(conflicts)
	return out, conflicts
}
