package httpapi

import (
	"slices"
	"testing"

	"github.com/yeisme/weft/internal/domain"
)

func TestTopicAssetOrderPrefersCoverThenModulesThenTasks(t *testing.T) {
	topic := domain.Topic{CoverAssetID: "  cover ", Modules: []domain.TopicModule{
		{AssetIDs: []string{"one", "two", "cover"}},
		{AssetIDs: []string{"", "two", "three"}},
	}}
	tasks := []domain.CreatorTask{
		{AssetIDs: []string{"three", "four", " five "}},
		{AssetIDs: []string{"six", "seven", "eight"}},
	}
	want := []string{"cover", "one", "two", "three", "four", "five", "six", "seven"}
	if got := topicAssetOrder(topic, tasks); !slices.Equal(got, want) {
		t.Fatalf("asset order: %v", got)
	}
}
