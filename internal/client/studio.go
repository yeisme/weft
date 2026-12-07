package client

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
)

// StudioJSON uses the existing authenticated loopback or UDS client transport.
func (c *Client) StudioJSON(ctx context.Context, method, path string, body any) (json.RawMessage, error) {
	if !strings.HasPrefix(path, "/api/v1/") {
		return nil, errors.New("invalid studio API path")
	}
	var out json.RawMessage
	_, e := c.doJSON(ctx, method, path, body, nil, &out)
	return out, e
}

func (c *Client) StudioOperation(ctx context.Context, op string, args json.RawMessage) (any, error) {
	method := op
	var params any = args
	if strings.HasPrefix(op, "weft_") {
		method = "tools/call"
		params = map[string]any{"name": op, "arguments": args}
	}
	data, e := c.StudioJSON(ctx, "POST", "/api/v1/mcp", map[string]any{"jsonrpc": "2.0", "id": 1, "method": method, "params": params})
	if e != nil {
		return nil, e
	}
	var rpc struct {
		Result json.RawMessage
		Error  *struct{ Message string }
	}
	if e = json.Unmarshal(data, &rpc); e != nil {
		return nil, e
	}
	if rpc.Error != nil {
		return nil, errors.New(rpc.Error.Message)
	}
	if method == "tools/call" {
		var t struct {
			StructuredContent json.RawMessage
			IsError           bool
		}
		if e = json.Unmarshal(rpc.Result, &t); e != nil {
			return nil, e
		}
		if t.IsError {
			return nil, errors.New("studio tool call failed")
		}
		return t.StructuredContent, nil
	}
	return rpc.Result, nil
}
