package domain

// CollectionUndoSnapshot captures a deleted folder for change_log undo/redo.
type CollectionUndoSnapshot struct {
	Collection Collection `json:"collection"` // the deleted row; Items carries members with position
	ChildIDs   []string   `json:"child_ids,omitempty"`
}
