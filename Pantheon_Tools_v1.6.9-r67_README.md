# Pantheon Tools v1.6.9-r67

## Change: Slim Events strip, no workspace displacement

The previous r66 fix added a large body top-padding offset to make room for the announcement bar. This release removes that offset entirely. The green Events banner now occupies only a 24px overlay strip directly below the measured toolbar (22px on narrow screens). It uses the app shell's pre-existing top padding, adds no black spacer, does not move the workspace, and does not intercept pointer input.

The Events banner remains global and visible on all app pages, including when no events are scheduled. Toolbar height is still measured with ResizeObserver so the strip follows the bottom edge of wrapped toolbars.

All other r66 functionality is preserved.

## Verification

- Banner CSS has no body padding, page margin, or workspace-offset rule.
- Desktop strip height is 24px; narrow-screen height is 22px.
- Banner begins exactly at the measured toolbar bottom.
- Pointer input passes through the strip.
- Release marker consistency, JavaScript syntax, regression tests, and ZIP integrity verified.

Not deployed or visually verified against the production site.
