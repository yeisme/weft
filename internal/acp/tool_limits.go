package acp

import "time"

// turnLimits bounds one turn of the built-in Agent.
type turnLimits struct {
	rounds   int
	duration time.Duration
}

var defaultTurnLimits = turnLimits{rounds: 40, duration: 20 * time.Minute}

// parallelTools is how many tools that only read may run at once.
const parallelTools = 4

// closingWords are for the end of a turn that reached a limit: what the model is asked for, and what the
// person reads when it gives nothing.
type closingWords struct{ ask, fallback string }

func closingFor(locale string) closingWords {
	return closingWords{
		ask: inLocale(locale,
			"这次任务可用的工具次数或时间已经用完，不要再调用任何工具。请用几句话说明：已经完成了什么，还剩下什么。",
			"The tool rounds or the time for this task are used up, so do not call any more tools. Say in a few sentences what has been done and what is left."),
		fallback: inLocale(locale,
			"这次任务可用的工具次数或时间用完了，还没有做完。发一条消息可以接着做。",
			"The tool rounds or the time for one task ran out before the work was finished. Send a message to go on."),
	}
}
