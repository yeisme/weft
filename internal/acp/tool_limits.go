package acp

import "strings"

func toolLimitSummary(system string) string {
	if strings.ContainsAny(system, "的了请中文") {
		return "已完成当前可用的工具操作。已完成的内容如上，尚未完成的部分需要继续处理。"
	}
	return "The tool-call limit was reached. Here is what was completed so far. Continue with the remaining work in a follow-up."
}
