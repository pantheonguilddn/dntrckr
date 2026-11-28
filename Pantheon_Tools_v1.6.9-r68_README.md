# Pantheon Tools v1.6.9-r68

## Events strip alignment and static multi-event display

The Events banner now starts immediately after the member sidebar on desktop. Its horizontal position is measured from the actual workspace start after both sidebar columns using `getBoundingClientRect()` and follows the sidebar when it is expanded or collapsed. At tablet/mobile widths, the member pane is in normal page flow, so the banner spans the content width from the left edge.

All currently active and future scheduled events are displayed together in one static line, separated by `|`. The 7-second announcement rotation has been removed. Event countdown text refreshes every 30 seconds so the banner stays current without rotating messages.

The slim 24px desktop / 22px narrow-screen height is preserved. No body padding, workspace offset, extra top space, or black spacer is introduced.

## Verification

- Sidebar left offset is measured dynamically and updates on sidebar resize/collapse, body layout changes, and viewport resize.
- Desktop banner starts at the actual left edge of the workspace, after the navigation rail and member-presence sidebar.
- Responsive layout resets the offset to zero when the sidebar becomes an in-flow panel.
- All eligible active/upcoming messages are concatenated using ` | ` in a single static line.
- No event-banner rotation timer remains; only the 30-second countdown refresh remains.
- Release markers, JavaScript syntax, targeted banner assertions, and ZIP integrity checked.

Not deployed or visually verified against the production site.
