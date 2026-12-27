package migrate

import (
	"strings"
	"testing"
	"testing/fstest"
)

func TestLoadRefusesTwoMigrationsOfOneNumber(t *testing.T) {
	files := fstest.MapFS{}
	for _, name := range []string{"001_first", "002_folders", "002_templates"} {
		files["migrations/"+name+".up.sql"] = &fstest.MapFile{Data: []byte("SELECT 1;")}
		files["migrations/"+name+".down.sql"] = &fstest.MapFile{Data: []byte("SELECT 1;")}
	}
	if _, err := loadMigrations(files); err == nil || !strings.Contains(err.Error(), "002_templates") {
		t.Fatalf("two migrations with the number 2: %v, want an error that names the second", err)
	}
	delete(files, "migrations/002_templates.up.sql")
	delete(files, "migrations/002_templates.down.sql")
	if got, err := loadMigrations(files); err != nil || len(got) != 2 {
		t.Fatalf("loadMigrations = %d, %v", len(got), err)
	}
}
