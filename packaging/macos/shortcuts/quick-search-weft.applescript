-- Weft Companion — Quick Search Weft Vault via `weft://search` Deep Link
-- Bind this script in macOS Shortcuts, Automator, or FastScripts to jump straight into
-- Weft Studio with a SOOTY query (e.g. `stage:curated color:#A8482A tag:ui`).

on run
	set defaultQuery to ""
	try
		set clipStr to (the clipboard as text)
		if (length of clipStr) > 0 and (length of clipStr) ≤ 64 and (clipStr does not contain return) and (clipStr does not contain linefeed) then
			set defaultQuery to clipStr
		end if
	end try

	set dlg to display dialog "Search Weft Vault (SOOTY syntax supported):" default answer defaultQuery with title "Search Weft" buttons {"Cancel", "Search"} default button "Search"
	set q to text returned of dlg
	if q is "" then return

	set encodedQ to do shell script "/usr/bin/python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=\"\"))' " & quoted form of q
	do shell script "/usr/bin/open " & quoted form of ("weft://search?q=" & encodedQ)
end run
