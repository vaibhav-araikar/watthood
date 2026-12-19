# Step 281 · Reports and disputes for drivers and hosts

This is a separate React preview for synthetic use on this computer. It uses the Step 280 participant endpoints, their authentication middleware and the existing transactional dispute services. The installer adds files only. The normal frontend, application server, money movement and public routes stay unchanged.

## Check the build

Run Run.ps1 in the extracted ZIP with -Root pointing at WattHood. This checks the patch files, runs both test suites, builds the regular frontend and a separate temporary preview, then runs the Step 280 HTTP suite and a new preview verifier. Use a dedicated MongoDB test replica set. The scripts create random databases and delete only their own test databases. Do not use a production URI.

## Optional hands-on check

Pass -Browser to Run.ps1 or Verify.ps1. After the automated checks, open each complete private link in a different tab. Each link expires with its synthetic login in about 15 minutes. Never paste the links, database URI or personal photos in chat.

1. In both tabs, choose Response requested. Check that no reporter identity, report topic, message or attached evidence appears.
2. Type a short synthetic reply, choose Use sample and then Send response. Wait for the receipt and four remaining responses in each tab.
3. Refresh each tab. Replied should appear on the invitation. Inspect the Resolved filter and check that there is no reply form on closed cases.
4. Choose New case. Select a session and a topic, then submit synthetic text. Check the new case in your own list. The other tab should not show it after refreshing. The image field becomes available after opening a case.
5. In the terminal press Enter to check both invited image responses. An unfinished step prints a reminder and keeps the server running. Q cancels and requests cleanup. Avoid force-closing the terminal.

The terminal checks the two persisted invited image responses. It does not certify every visual check. All data in the preview is temporary. A report makes no real emergency notification.

## Boundaries and privacy

The preview creates four synthetic sessions and fixtures for both roles. Its authenticated /preview/me directory is limited to the latest 50 cases per reporter plus one synthetic invitation, validated against the current response window. Session labels and dates are synthetic. Private descriptions, other participants' messages, identities and investigator findings are excluded. The only extra image endpoint returns a generated test meter. The admin API is blocked in the preview. Each role sees their own count, case outcome when authorized and at most five response slots per case.

The server listens on an ephemeral IPv4 loopback port. The fragment is removed on first load. Tab storage retains only a temporary opaque preview handle to support refresh. Session JWTs stay server-side. Text and photos stay in memory until submission or navigation. Changing cases, refreshing, closing the form or ending a session discards unsent work. Unchanged retries in the same form reuse the same request ID. To recover after losing a receipt, refresh and check the case list and sent count before composing a new entry.

Attach a JPEG or PNG up to 3 MiB. The browser checks size, type and file signatures. The service checks the full image and stores a sanitized derivative. This preview does not include a production inbox, live invitation delivery, emergency dispatch, an investigator dashboard, financial decisions or public activation.
