# Group roles

- Group owners and admins can rename groups and manage membership.
- Only the group owner can promote an active member to admin or demote an admin to member.
- The owner role cannot be assigned or changed through the member-role endpoint.
- Role updates require current active owner membership and target an active member by username.
- The Flutter group-management menu exposes the role action; server authorization remains authoritative.

- A regular member can leave through the group leave action; their membership is marked inactive while message history remains.
- The current owner must transfer ownership before leaving. Transfer is restricted to an active group member; the recipient becomes owner and the previous owner becomes admin.
- Leaving and ownership transfer are serialized with other roster changes to prevent stale-role authorization.
- API routes: `POST /api/v1/conversations/:conversationId/leave` and `PATCH /api/v1/conversations/:conversationId/owner/:username`.
