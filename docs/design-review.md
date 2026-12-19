# SyncTeam page review

The landing page's cream paper, dotted texture, mint/yellow/pink accents, ink outlines, solid offset shadows and system typeface now carry through SyncTeam. Buttons, forms, navigation, dialogs and scrollbars share the same treatment. The homepage keeps its approved 90% scale, moving ribbons, hidden interactive preview and creator credit.

The sign-in/sign-up illustrations have a visible curved arrow between their two cards; the star and explanatory paragraph are removed. Clicking between the landing page and these forms slides the current page left while the destination enters from the right. The images below show the settled pages. Reduced-motion settings and browsers without same-document View Transitions navigate immediately.

The dashboard omits the footer slogans, sidebar promotion/sample avatars and WORKSPACE caption. Saved canvases now have white title panels and preview backgrounds chosen from twelve theme colors, with their drawing layers rendered transparently above the accent. Assigned colors persist; user-created background layers retain their colors. The sidebar filters bring the canvas list into view. Workspace creation, naming, deletion and history-restoration prompts use themed app dialogs. The shared square scrollbar and viewport-aligned canvas menus remain.

Review the pages in the order below. Desktop and phone screenshots show isolated example accounts and data, not a public deployment. Routes that need a session, approved admin browser or valid invitation still enforce those requirements.

Scrollable canvas shelves now show faded strips of real adjacent cards: [first page](images/theme/canvas-peeks-first.png), [middle page](images/theme/canvas-peeks-middle.png), [last page](images/theme/canvas-peeks-last.png) and [phone](images/theme/canvas-peeks-mobile.png). These captures show the latest card alignment: the first desktop/tablet column starts at the same left edge as the heading and featured template. A muted current/total page count sits immediately left of the arrows, including the [two-page filtered list](images/theme/canvas-two-pages.png). The shelf's horizontal scrollbar is hidden, with arrows and continuous scrolling retained. Shelves that fit on one page have no edge cues or paging group.

The right fade now reaches complete transparency slightly inside the Find a canvas field's right edge, with a short transparent finish for visual alignment. The counter uses the same theme typeface in a larger semibold style. Vertical wheel scrolling moves the page; horizontal trackpad/wheel gestures move the canvas shelf.

Saved-canvas cards retain their 90% sizing, paging and hover effects. Invitations is now a sidebar navigation item in the dashboard and remains a mint bell-only control in the canvas. The inbox header and empty state no longer include the promotional eyebrow or refresh footer.

The latest workspace reference replaces the earlier dotted creation card with one yellow top-right New canvas button. One large featured template and two compact alternatives appear above Your canvases. Brainstorm, Flowchart and Sprint planning take turns as the spotlight on each dashboard entry, including after sign-in and returning from a canvas; each has a short playful line. The featured illustration lifts together with its connecting arrows on hover. Side-template illustrations have a gentler five-pixel lift that stays inside their cards. Saved titles and metadata remain larger, and empty saved canvases use shallower covers. The avatar remains the only Account settings entry, alongside explicit Sign out.

Current spotlight hover examples: [Brainstorm](images/theme/template-brainstorm-hover.png), [Flowchart](images/theme/template-flow-hover.png) and [Sprint planning](images/theme/template-sprint-hover.png). The [editable Sprint planning canvas](images/theme/sprint-template.png) shows the new third template after a real text edit and undo/redo check. The main dashboard, Recently opened, Archived, empty-workspace, profile and invitation captures below have been refreshed for this layout; other panels retain their earlier theme-review captures.

The smaller contained side-template hovers are shown separately: [Brainstorm](images/theme/side-template-brainstorm-hover.png), [Flowchart](images/theme/side-template-flow-hover.png) and [Sprint planning](images/theme/side-template-sprint-hover.png).

Account settings reads actual linked-provider state. Linked Google/GitHub controls are gray and disabled and use the sign-in/sign-up pixel icons. The account screenshots below use isolated example data; OAuth provider consent was simulated for verification.

| Page                                        | Route                          | Desktop                                      | Phone                                               |
| ------------------------------------------- | ------------------------------ | -------------------------------------------- | --------------------------------------------------- |
| Landing page                                | `/`                            | [View](images/homepage.png)                  | [View](images/homepage-mobile.png)                  |
| Sign up                                     | `/signup`                      | [View](images/theme/signup.png)              | [View](images/theme/signup-mobile.png)              |
| Sign in                                     | `/signin`                      | [View](images/theme/signin.png)              | [View](images/theme/signin-mobile.png)              |
| Email verification and six-digit code entry | `/verify-email`                | [View](images/theme/verify-email.png)        | [View](images/theme/verify-email-mobile.png)        |
| Request/resend verification                 | `/resend-verification`         | [View](images/theme/resend-verification.png) | [View](images/theme/resend-verification-mobile.png) |
| Forgot password                             | `/forgot-password`             | [View](images/theme/forgot-password.png)     | [View](images/theme/forgot-password-mobile.png)     |
| Reset code and new password                 | `/reset-password`              | [View](images/theme/reset-password.png)      | [View](images/theme/reset-password-mobile.png)      |
| Account settings                            | `/account`                     | [View](images/theme/account.png)             | [View](images/theme/account-mobile.png)             |
| Dashboard and saved canvases                | `/dashboard`                   | [View](images/theme/dashboard.png)           | [View](images/theme/dashboard-mobile.png)           |
| Recently opened canvases                    | `/dashboard` → Recently opened | [View](images/theme/dashboard-recent.png)    | [View](images/theme/dashboard-recent-mobile.png)    |
| Archived canvases                           | `/dashboard` → Archived        | [View](images/theme/dashboard-archived.png)  | [View](images/theme/dashboard-archived-mobile.png)  |
| Collaborative canvas                        | `/board/:id`                   | [View](images/theme/canvas.png)              | [View](images/theme/canvas-mobile.png)              |
| Guest entry                                 | `/guest#<invitation>`          | [View](images/theme/guest-join.png)          | [View](images/theme/guest-join-mobile.png)          |
| Guest canvas, view only                     | `/guest/:id`                   | [View](images/theme/guest-canvas.png)        | [View](images/theme/guest-canvas-mobile.png)        |
| Admin sign-in                               | `/admin`                       | [View](images/theme/admin.png)               | [View](images/theme/admin-mobile.png)               |
| Owner browser enrollment                    | `/admin/setup`                 | [View](images/theme/admin-setup.png)         | [View](images/theme/admin-setup-mobile.png)         |
| Invited admin enrollment                    | `/admin/accept#<invitation>`   | [View](images/theme/admin-accept.png)        | [View](images/theme/admin-accept-mobile.png)        |
| Admin dashboard and invitation form         | `/admin` after authorization   | [View](images/theme/admin-dashboard.png)     | [View](images/theme/admin-dashboard-mobile.png)     |

The same theme also covers these panels and states, including [Google linked](images/theme/google-linked.png), [Google linked on phone](images/theme/google-linked-mobile.png), [GitHub linked](images/theme/github-linked.png) and [GitHub linked on phone](images/theme/github-linked-mobile.png):

| Surface                               | Desktop                                             | Phone                                                  |
| ------------------------------------- | --------------------------------------------------- | ------------------------------------------------------ |
| Empty workspace                       | [View](images/theme/dashboard-empty.png)            | [View](images/theme/dashboard-empty-mobile.png)        |
| Saved blank canvases                  | [View](images/theme/dashboard-empty-covers.png)     | [View](images/theme/dashboard-empty-covers-mobile.png) |
| Avatar account menu                   | [View](images/theme/profile-menu.png)               | [View](images/theme/profile-menu-mobile.png)           |
| Saved-canvas options menu             | [View](images/theme/dashboard-menu.png)             | [View](images/theme/dashboard-menu-mobile.png)         |
| Create a workspace                    | [View](images/theme/new-workspace.png)              | [View](images/theme/new-workspace-mobile.png)          |
| Confirm canvas deletion               | [View](images/theme/delete-canvas.png)              | [View](images/theme/delete-canvas-mobile.png)          |
| Expanded toolkit                      | [View](images/theme/canvas-toolkit.png)             | [View](images/theme/canvas-toolkit-mobile.png)         |
| Aligned minimap and zoom              | [View](images/theme/canvas-minimap.png)             | [View](images/theme/canvas-minimap-mobile.png)         |
| More canvas tools                     | [View](images/theme/canvas-more-tools.png)          | Anchored beside its three-dot button                   |
| Flowchart shape library               | [View](images/theme/canvas-shapes.png)              | Opens from the canvas toolbar                          |
| Sharing, member roles and guest links | [View](images/theme/canvas-share.png)               | [View](images/theme/canvas-share-mobile.png)           |
| Version history                       | [View](images/theme/canvas-history.png)             | [View](images/theme/canvas-history-mobile.png)         |
| Keyboard shortcuts                    | [View](images/theme/canvas-shortcuts.png)           | [View](images/theme/canvas-shortcuts-mobile.png)       |
| Canvas comments                       | [View](images/theme/canvas-comment.png)             | [View](images/theme/canvas-comment-mobile.png)         |
| Invitation inbox                      | [View](images/theme/invitations.png)                | [View](images/theme/invitations-mobile.png)            |
| Canvas invitation inbox               | [View](images/theme/canvas-invitations-desktop.png) | [View](images/theme/canvas-invitations-mobile.png)     |
| Unavailable invitation                | [View](images/theme/invite-unavailable.png)         | [View](images/theme/invite-unavailable-mobile.png)     |

Style/properties, extra tools, minimap, follow controls, export/import menus, board menus, validation errors, loading, offline and permission states use the shared controls and surfaces. `/create` and `/invite/:token` are transitional flows into a canvas, not additional editor pages. Verification and reset code entry are part of the routes listed above; there is no separate `/verify-code` route.

Existing saved artwork retains its colors. Newly created objects and starter templates use the mint, yellow, pink, blue and ink palette. Canvas coordinates and text layout retain their existing behavior; the editor does not inherit the homepage's CSS zoom.

Native file pickers, browser-owned permission prompts and external identity-provider pages retain their own appearance. Application naming/confirmation prompts now use the shared themed dialogs. OAuth buttons remain controlled by actual provider configuration.
