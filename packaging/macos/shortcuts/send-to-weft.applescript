-- Weft Companion — Finder Quick Action / Droplet AppleScript ("Send to Weft")
-- Works both as:
--   1. Finder selection script (run directly from Script Menu / Shortcuts / Raycast)
--   2. Automator Quick Action or macOS Droplet (`on open droppedItems`)

on run
	tell application "Finder"
		set selectedItems to selection as alias list
	end tell
	if (count of selectedItems) is 0 then
		display notification "Select one or more files in Finder first." with title "Weft"
		return
	end if
	sendFilesToWeft(selectedItems)
end run

on open droppedItems
	sendFilesToWeft(droppedItems)
end open

on sendFilesToWeft(itemList)
	set pathPrefix to "export PATH=\"/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH\"; "
	set weftBin to do shell script pathPrefix & "command -v weft || true"
	if weftBin is "" then
		display alert "Weft CLI not found" message "Install weft CLI or ensure it is available in /opt/homebrew/bin or /usr/local/bin." as warning
		return
	end if

	set savedCount to 0
	set failedCount to 0
	set lastFile to ""

	repeat with f in itemList
		set posixPath to POSIX path of f
		set isDir to (posixPath ends with "/")
		if not isDir then
			try
				do shell script pathPrefix & quoted form of weftBin & " capture file " & quoted form of posixPath & " --tags finder --stage spark >/dev/null"
				set savedCount to savedCount + 1
				set lastFile to (do shell script "basename " & quoted form of posixPath)
			on error
				set failedCount to failedCount + 1
			end try
		end if
	end repeat

	if savedCount > 0 and failedCount = 0 then
		if savedCount = 1 then
			display notification lastFile with title "Saved to Weft"
		else
			display notification ("Captured " & savedCount & " files to Weft Vault") with title "Saved to Weft"
		end if
	else if savedCount > 0 then
		display notification ("Saved " & savedCount & " files (" & failedCount & " skipped)") with title "Weft Partial Capture"
	else
		display notification "No eligible files were captured." with title "Weft"
	end if
end sendFilesToWeft
