package research

import (
	"errors"
	"fmt"
	"regexp"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

// words are what people read: notes, step labels, the report's headings and the messages in a conversation. The prompts
// are in links_prompts.go.
type words struct{ zh bool }

func wordsFor(locale string) words {
	l := strings.ToLower(locale)
	return words{zh: strings.HasPrefix(l, "zh") || strings.HasPrefix(l, "cmn")}
}

func (w words) pick(zh, en string) string {
	if w.zh {
		return zh
	}
	return en
}

// problem is an error a person may meet in Studio, in their language.
func (w words) problem(code domain.ErrorCode, zh, en string) error {
	return domain.NewError(code, w.pick(zh, en))
}

func (w words) tooManyLinks() error {
	return w.problem(domain.ErrInvalidArgument, "一次最多调研十个链接", "one run takes at most ten links")
}

// badAddress says why an address is not taken: it is not one, or it is one Weft does not open.
func (w words) badAddress(raw string, err error) error {
	var refused *domain.APIError
	if errors.As(err, &refused) && refused.Code == domain.ErrForbiddenOrigin {
		_, address, found := strings.Cut(raw, "://")
		if !found {
			address = raw
		}
		address = clipRunes(strings.TrimSuffix(address, "/"), 80)
		return w.problem(domain.ErrForbiddenOrigin, address+" 在本机或内网里，Weft 只打开公开的网页", address+" is on this computer or a private network. Weft only opens public pages")
	}
	return w.notAnAddress(raw)
}

func (w words) notAnAddress(raw string) error {
	return w.problem(domain.ErrInvalidArgument, "这不是一个网址："+clipRunes(raw, 80), "that is not a web address: "+clipRunes(raw, 80))
}

func (w words) alreadyEnded() error {
	return w.problem(domain.ErrPreconditionRequired, "这次调研已经结束了", "this run has already ended")
}

// list joins names the way the language does.
func (w words) list(names []string) string {
	return strings.Join(names, w.pick("、", ", "))
}

// The one line beside the Agent's figure. Each fits in 60 characters.

func (w words) starting() string { return w.pick("准备开始", "Getting started") }

func (w words) waiting() string {
	return w.pick("等前面的调研做完就开始", "Starts when the runs ahead are done")
}

func (w words) reading(what string) string {
	return w.line(w.pick("在读 ", "Reading ") + what)
}

func (w words) deciding() string {
	return w.pick("在看读到的内容，决定下一步", "Deciding what to read next")
}

func (w words) searching(q string) string {
	return w.line(w.pick("在搜索「", "Searching for “") + q + w.pick("」", "”"))
}

func (w words) writing() string { return w.pick("在写报告", "Writing the report") }

func (w words) matching() string {
	return w.pick("看看素材库里哪些和它有关", "Looking for related things in your library")
}

func (w words) line(s string) string { return clipRunes(s, 60) }

func (w words) ended(status string) string {
	switch status {
	case "done":
		return w.pick("整理好了", "Done")
	case "partial":
		return w.pick("整理好了，还有缺的地方", "Done, with some things missing")
	case "cancelled":
		return w.pick("已停止", "Stopped")
	case "interrupted":
		return w.pick("Weft 关闭时中断了", "Interrupted when Weft closed")
	}
	return w.pick("没能完成", "Could not finish")
}

// Step labels.

func (w words) readStep(what string) string { return w.pick("读 ", "Read ") + what }

func (w words) searchStep(q string) string {
	return w.pick("搜索「", "Search “") + q + w.pick("」", "”")
}

func (w words) writeStep() string { return w.pick("写报告", "Write the report") }

func (w words) matchStep() string { return w.pick("对照素材库", "Compare with your library") }

func (w words) steerStep(text string) string {
	return clipRunes(w.pick("收到补充：", "You added: ")+oneLine(text), 60)
}

func (w words) skippedStep() string {
	return w.pick("跳过一个不在清单里的编号", "Skipped a number that is not on the list")
}

func (w words) againStep() string { return w.pick("接着上次继续", "Picking up where it stopped") }

func (w words) timeUpNote() string { return w.pick("时间到了", "Out of time") }

func (w words) searchFailed() string {
	return w.pick("这次搜索没有结果", "This search gave nothing back")
}

// The report.

func (w words) inferredMark() string { return w.pick("（推断）", " (inferred)") }

func (w words) gapsHeading() string { return w.pick("没查到的", "Still open") }

func (w words) nextHeading() string { return w.pick("接下来", "Next steps") }

func (w words) relatedHeading() string {
	return w.pick("素材库里相关的", "Related in your library")
}

func (w words) sourcesHeading() string { return w.pick("资料", "Sources") }

// why joins a related item and the reason it is related.
func (w words) why(item, reason string) string {
	if reason == "" {
		return item
	}
	return item + w.pick("：", " — ") + reason
}

func (w words) unreadHeading() string { return w.pick("没能读到", "Could not be read") }

// What Weft itself has to say about the reading.

func (w words) notRead(pages []string) string {
	return w.pick("没能读到：", "Could not read: ") + strings.Join(pages, w.pick("；", "; "))
}

func (w words) because(what, why string) string {
	return w.pick(what+"（"+why+"）", what+" ("+why+")")
}

func (w words) pageLimit(n int, skipped []string) string {
	if len(skipped) == 0 {
		return w.pick(fmt.Sprintf("读满了 %d 页的上限，还有链接没打开", n), fmt.Sprintf("The limit of %d pages was reached, so some links were not opened", n))
	}
	more := ""
	if len(skipped) > 3 {
		skipped, more = skipped[:3], w.pick(" 等", " and others")
	}
	return w.pick(fmt.Sprintf("读满了 %d 页的上限，没打开：", n), fmt.Sprintf("The limit of %d pages was reached; not opened: ", n)) + w.list(skipped) + more
}

func (w words) timeLimit() string {
	return w.pick("时间上限到了，没有读完想读的内容", "Time ran out before everything was read")
}

func (w words) scripted(pages []string) string {
	return w.list(pages) + w.pick(" 有一部分内容靠脚本加载，读到的可能不完整", " loads part of its content with scripts, so some may be missing")
}

func (w words) long(pages []string) string {
	return w.list(pages) + w.pick(" 很长，只读了和问题最相关的部分", " is long; only the most relevant parts were read")
}

func (w words) noSearch() string {
	return w.pick("没有可用的联网搜索，只顺着网页里的链接找", "No web search was available, so only links on the pages were followed")
}

// Reports made without a model.

func (w words) weftHeadline(n int) string {
	return w.pick(fmt.Sprintf("读到了 %d 个网页，还没有模型帮忙整理", n), fmt.Sprintf("Read %d %s; no model summed them up", n, plural(n, "page", "pages")))
}

func (w words) noModel() string {
	return w.pick("没有可用的模型，这里只有网页自己的介绍", "No model was available; this is only what the pages say about themselves")
}

func (w words) modelFailed() string {
	return w.pick("模型没有回答，这里只有网页自己的介绍", "The model did not answer; this is only what the pages say about themselves")
}

func (w words) connectModel() string {
	return w.pick("在设置里接一个模型，再回来接着查", "Connect a model in Settings, then carry on from here")
}

func (w words) retryLater() string {
	return w.pick("过一会儿再接着查", "Carry on in a little while")
}

func (w words) nothingHeadline() string {
	return w.pick("这些链接都没能读到内容", "None of these links could be read")
}

func (w words) nothingNext() string {
	return w.pick("在浏览器里打开网页，用扩展保存后再调研一次", "Open them in your browser, save them with the extension and try again")
}

// Messages in the conversation.

func (w words) cancelled(saved int) string {
	if saved == 0 {
		return w.pick("已停止这次调研，还没有保存任何网页。", "Stopped before anything was saved.")
	}
	return w.pick(fmt.Sprintf("已停止这次调研，%d 个链接已经保存在素材库里。", saved),
		fmt.Sprintf("Stopped; the %d %s already saved in your library.", saved, plural(saved, "link is", "links are")))
}

func (w words) interrupted() string {
	return w.pick("Weft 关闭时调研还没做完。读过的都还在，可以接着查。",
		"Weft closed before the research was done. What was read is kept, and it can carry on.")
}

func (w words) notStored() string {
	return w.pick("这次调研的进度没能保存下来，已经停止。", "The progress of this research could not be saved, so it stopped.")
}

// Why, for the run's error.

// forPrograms is what an error says to programs only: codes and the number of the request.
var forPrograms = regexp.MustCompile(`(?i)^\s*API Error:\s*(?:\d{3}\s*)?|\s*\([^()]*\b(?:request id|HTTP \d{3})\b[^()]*\)`)

func (w words) modelProblem(err error) string {
	said := oneLine(forPrograms.ReplaceAllString(domain.RedactSensitiveText(err.Error()), ""))
	return w.pick("模型没有回答：", "The model did not answer: ") + clipRunes(said, 200)
}

func (w words) notInShape() string {
	return w.pick("模型没有按要求的格式回答", "The model did not answer in the shape asked for")
}

func (w words) notInConversation() string {
	return w.pick("报告没能写进对话：", "The report could not be added to the conversation: ")
}

// Suggestions.

func (w words) tagSuggestion(tags []string) string {
	return w.pick("给保存的链接加标签：", "Tag the saved links: ") + w.list(tags)
}

func (w words) folderSuggestion(name string, isNew bool) string {
	if isNew {
		return w.pick("新建文件夹「"+name+"」并放进去", "File them into a new folder “"+name+"”")
	}
	return w.pick("放进文件夹「"+name+"」", "File them into “"+name+"”")
}

func (w words) noteSuggestion() string {
	return w.pick("把这份报告存成笔记", "Save this report as a note")
}

func (w words) pageSuggestion(title string) string {
	return w.pick("收藏网页「"+title+"」", "Save the page “"+title+"”")
}

func (w words) watchSuggestion(site string) string {
	return w.pick("每周看一次 "+site+" 有没有新内容", "Check "+site+" for news every week")
}

func (w words) watchName(site string) string {
	return w.pick("每周看看 "+site, "Weekly look at "+site)
}

func (w words) watchPrompt() string {
	return w.pick("看看有什么新内容，和上次比有什么变化。", "Say what is new and what changed since last time.")
}

func (w words) sharedWords(list []string) string {
	return w.pick("都提到了 "+w.list(list), "Both mention "+w.list(list))
}

func plural(n int, one, many string) string {
	if n == 1 {
		return one
	}
	return many
}

// clipRunes cuts text to n characters, marking the cut.
func clipRunes(s string, n int) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) <= n {
		return string(r)
	}
	return strings.TrimSpace(string(r[:n-1])) + "…"
}

// oneLine joins text into one line with single spaces.
func oneLine(s string) string { return strings.Join(strings.Fields(s), " ") }
