package acp

import (
	"fmt"
	"strings"
	"unicode"

	"github.com/yeisme/weft/internal/domain"
)

// nativeWords says what the built-in Agent found or did while no model is connected. A person reads these sentences in
// the conversation: they use the names that stand on the pages, leave out what there is none of, and never show an id.
type nativeWords struct{ zh bool }

func wordsFor(locale string) nativeWords { return nativeWords{zh: isChineseLocale(locale)} }

func (w nativeWords) say(zh, en string) string {
	if w.zh {
		return zh
	}
	return en
}

// some counts a thing: "3 份素材", "1 asset", "3 assets".
func (w nativeWords) some(n int, unit, one, many string) string {
	if w.zh {
		return fmt.Sprintf("%d %s", n, unit)
	}
	if n == 1 {
		return "1 " + one
	}
	return fmt.Sprintf("%d %s", n, many)
}

// join puts parts in a row the way the language does. Empty parts are left out.
func (w nativeWords) join(parts ...string) string {
	kept := parts[:0:0]
	for _, part := range parts {
		if part != "" {
			kept = append(kept, part)
		}
	}
	if w.zh {
		return strings.Join(kept, "、")
	}
	if len(kept) < 2 {
		return strings.Join(kept, "")
	}
	return strings.Join(kept[:len(kept)-1], ", ") + " and " + kept[len(kept)-1]
}

func when(ok bool, words string) string {
	if ok {
		return words
	}
	return ""
}

// waits goes with a change that is listed under the answer and has not been made.
func (w nativeWords) waits() string {
	return w.say("下面这一步还没做，你点了才做。\n", "This is not done yet. It waits below for your click.\n")
}

func (w nativeWords) readOnly() string {
	return w.say(
		"现在是「只看不改」，所以什么都没动。要它动手，在输入框下面换成「先问我」或「放手做」。\n",
		"It is set to “Look only”, so nothing was changed. To let it act, switch to “Ask first” or “Go ahead” below the text field.\n")
}

func (w nativeWords) screenMended(title string, before, after float64, mended, left int) string {
	out := fmt.Sprintf(w.say("「%s」修好了 %d 处，从 %.1f 分到 %.1f 分，满分 10。", "“%s”: %d mended, from %.1f to %.1f out of 10."), title, mended, before, after)
	if left > 0 {
		out += fmt.Sprintf(w.say("还有 %d 处要你来定，右边的「检查」里有。", " %d left for you to decide, under “Check” on the right."), left)
	}
	return out + w.say("\n\n改之前的那一版还在，到「版本」里能换回去。\n", "\n\nThe version from before is kept under “Versions”.\n")
}

// screenSeen describes a screen as it runs. The troubles themselves stand in the panel beside it, in the person's words.
func (w nativeWords) screenSeen(title string, score float64, found, notes int, live map[string]any) string {
	var b strings.Builder
	b.WriteString(fmt.Sprintf(w.say("「%s」现在 %.1f 分，满分 10。", "“%s” scores %.1f out of 10."), title, score))
	if found > 0 {
		b.WriteString(fmt.Sprintf(w.say("查出 %d 处问题，右边的「检查」里一条条列着。", " %s found, listed under “Check” on the right."), w.foundOf(found)))
	} else {
		b.WriteString(w.say("没有查出问题。", " Nothing is wrong with it."))
	}
	if notes > 0 {
		b.WriteString(fmt.Sprintf(w.say("还有 %s没处理。", " %s open."), w.some(notes, "条批注", "note is still", "notes are still")))
	}
	if live != nil {
		failed, _ := live["runtime_errors"].([]any)
		lost, _ := live["broken_images"].([]any)
		wide, _ := live["horizontal_overflow"].(bool)
		troubles := w.join(
			when(len(failed) > 0, w.some(len(failed), "个脚本报错", "script failed", "scripts failed")),
			when(wide, w.say("内容比画面宽", "the content is wider than the screen")),
			when(len(lost) > 0, w.some(len(lost), "张图打不开", "picture did not load", "pictures did not load")),
		)
		if troubles != "" {
			b.WriteString(w.say("打开来看：", " When opened: ") + troubles + w.say("。", "."))
		}
	}
	return b.String() + "\n"
}

// foundOf is the English count; Chinese has the number in its own sentence.
func (w nativeWords) foundOf(n int) any {
	if w.zh {
		return n
	}
	return w.some(n, "", "thing was", "things were")
}

func (w nativeWords) canvas(cards, lines, over, alone int) string {
	if cards == 0 {
		return w.say("画布上还没有东西。\n", "The canvas is still empty.\n")
	}
	out := w.say("画布上有 ", "The canvas holds ") +
		w.join(w.some(cards, "张卡片", "card", "cards"), when(lines > 0, w.some(lines, "条连线", "line", "lines"))) + w.say("。", ".")
	if over > 0 {
		out += fmt.Sprintf(w.say("%s叠在一起。", " %s."), w.some(over, "处", "pair overlaps", "pairs overlap"))
	}
	if alone > 0 && cards > 1 {
		out += fmt.Sprintf(w.say("%s没有和别的连上。", " %s not connected."), w.some(alone, "张", "card is", "cards are"))
	}
	return out + "\n"
}

func (w nativeWords) docAdded(title string) string {
	return fmt.Sprintf(w.say(
		"已经加到「%s」末尾。加之前的样子在它的历史版本里，随时能换回去。\n\n",
		"Added to the end of “%s”. How it was before is kept in its version history.\n\n"), title)
}

func (w nativeWords) doc(p *domain.CreatorProject, text string, done, open, tasks int, headings [][]string) string {
	length := 0
	for _, r := range text {
		if !unicode.IsSpace(r) {
			length++
		}
	}
	var b strings.Builder
	b.WriteString(fmt.Sprintf(w.say("「%s」标着「%s」，写了 %d 字", "“%s” is marked “%s” and has %d characters"), p.Title, w.stage(p.Stage), length))
	uses := w.join(when(len(p.Assets) > 0, w.say("用到 ", "")+w.some(len(p.Assets), "份素材", "asset", "assets")), when(tasks > 0, w.say("有 ", "")+w.some(tasks, "个任务", "task", "tasks")))
	if uses != "" {
		b.WriteString(w.say("，", ", with ") + uses)
	}
	b.WriteString(w.say("。\n", ".\n"))
	names := make([]string, 0, len(headings))
	for _, h := range headings {
		if name := strings.TrimSpace(h[1]); name != "" && name != p.Title {
			names = append(names, name)
		}
	}
	if few := names[:min(len(names), 6)]; len(few) > 0 {
		more := when(len(names) > len(few), w.say(" 等", " and more"))
		b.WriteString("\n" + w.say("分成：", "Its parts: ") + strings.Join(few, w.say("、", ", ")) + more + w.say("。\n", ".\n"))
	}
	if open > 0 {
		b.WriteString("\n" + fmt.Sprintf(w.say("清单里有 %d 条，做完了 %d 条。没做完的可以变成任务。\n", "Its checklist has %d items, %d of them done. The rest can become tasks.\n"), done+open, done))
	}
	return b.String()
}

func (w nativeWords) found(query string, n int) string {
	if n == 0 {
		return fmt.Sprintf(w.say("没有找到「%s」。换个短一点的词再试。\n", "Nothing was found for “%s”. Try a shorter word.\n"), query)
	}
	if w.zh {
		return fmt.Sprintf("「%s」找到 %d 个：\n\n", query, n)
	}
	return fmt.Sprintf("%s for “%s”:\n\n", w.some(n, "", "result", "results"), query)
}

func (w nativeWords) folderMade(name string) string {
	return fmt.Sprintf(w.say("文件夹「%s」建好了，在左边的文件夹里。\n", "The folder “%s” is there, under Folders on the left.\n"), name)
}

func (w nativeWords) taskMade(title string) string {
	return fmt.Sprintf(w.say("任务「%s」建好了，在待办里。\n", "The task “%s” is there, under To Do.\n"), title)
}

func (w nativeWords) prototypeMade(title string) string {
	return fmt.Sprintf(w.say("原型「%s」建好了，点下面打开。\n", "The prototype “%s” is there. Open it below.\n"), title)
}

func (w nativeWords) overview(assets, untagged, docs, prototypes, tasks int) string {
	have := w.join(
		when(assets > 0, w.some(assets, "份素材", "asset", "assets")),
		when(docs > 0, w.some(docs, "篇文档", "document", "documents")),
		when(prototypes > 0, w.some(prototypes, "个原型", "prototype", "prototypes")),
	)
	if have == "" && tasks == 0 {
		return w.say("库里还是空的。拖一张图进来，或者贴一个链接，就能开始。\n", "Your library is still empty. Drop a picture or paste a link to begin.\n")
	}
	out := ""
	if have != "" {
		out = w.say("现在有 ", "You have ") + have + w.say("。", ".")
	}
	if tasks > 0 {
		out = strings.TrimSpace(out + w.say("", " ") + fmt.Sprintf(w.say("%s还没做完。", "%s open."), w.some(tasks, "个任务", "task is", "tasks are")))
	}
	if untagged > 0 {
		out += w.say("", " ") + fmt.Sprintf(w.say("%s没有标签。", "%s no tags."), w.some(untagged, "份素材", "asset has", "assets have"))
	}
	return out + "\n"
}

// noModel is all the built-in Agent can say when it has neither a model nor its tools.
func (w nativeWords) noModel() string {
	return w.say(
		"还没有接模型，所以这句话我答不了。到「设置 → 模型」接一个，或者在输入框下面换成这台电脑上已经装好的 Agent，就能聊了。\n",
		"No model is connected, so I cannot answer this. Connect one under Settings → Models, or switch below the text field to an agent that is installed on this computer.\n")
}

func (w nativeWords) stage(stage domain.ProjectStage) string {
	switch stage {
	case domain.ProjectIdea:
		return w.say("构想", "Idea")
	case domain.ProjectBuilding:
		return w.say("实现中", "Building")
	case domain.ProjectRealized:
		return w.say("已定稿", "Ready")
	case domain.ProjectMonetized:
		return w.say("已交付", "Shipped")
	default:
		return string(stage)
	}
}
