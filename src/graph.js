const GRAPH_BASE = "https://graph.microsoft.com/v1.0";

/** Friendly folder names mapped to Graph well-known folder names. */
export const FOLDERS = {
  inbox: "inbox",
  junk: "junkemail",
  deleted: "deleteditems",
  sent: "sentitems",
  archive: "archive",
  drafts: "drafts",
};

const LIST_FIELDS = "id,subject,from,receivedDateTime,isRead,bodyPreview";

/**
 * Thin Microsoft Graph mail client.
 * @param {{ getToken: () => Promise<string>, fetchImpl?: typeof fetch }} deps
 */
export function createGraphClient({ getToken, fetchImpl = fetch }) {
  async function request(method, pathOrUrl, { body, headers = {}, retried = false } = {}) {
    const url = pathOrUrl.startsWith("https://") ? pathOrUrl : `${GRAPH_BASE}${pathOrUrl}`;
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.hostname !== "graph.microsoft.com" || parsed.username) {
      throw new Error(`Refusing to send the token to ${parsed.hostname}`);
    }
    const token = await getToken();
    const response = await fetchImpl(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    if (response.status === 429 && !retried) {
      const waitSeconds = Math.min(Number(response.headers.get("retry-after")) || 2, 10);
      await new Promise((resolve) => setTimeout(resolve, waitSeconds * 1000));
      return request(method, pathOrUrl, { body, headers, retried: true });
    }
    if (response.status === 204) return {};

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.error?.message || `Microsoft Graph returned HTTP ${response.status}`);
    }
    return data;
  }

  const messagePath = (id) => `/me/messages/${encodeURIComponent(id)}`;

  return {
    /**
     * @param {{ folder: string, limit: number, skip?: number, unreadOnly?: boolean, from?: string, search?: string }} opts
     */
    async listMessages({ folder, limit, skip = 0, unreadOnly = false, from, search }) {
      const params = new URLSearchParams({ $top: String(limit), $select: LIST_FIELDS });
      if (search) {
        // Graph does not allow $search together with $filter, $orderby or $skip.
        params.set("$search", `"${search.replaceAll('"', "")}"`);
      } else {
        const filters = [];
        if (unreadOnly) filters.push("isRead eq false");
        if (from) filters.push(`from/emailAddress/address eq '${from.replaceAll("'", "''")}'`);
        if (filters.length) params.set("$filter", filters.join(" and "));
        else params.set("$orderby", "receivedDateTime desc");
        if (skip) params.set("$skip", String(skip));
      }
      const data = await request("GET", `/me/mailFolders/${FOLDERS[folder]}/messages?${params}`);
      const messages = data.value ?? [];
      return search && unreadOnly ? messages.filter((m) => !m.isRead) : messages;
    },

    /** Returns up to `max` sender addresses from a folder, following pagination. */
    async listSenders({ folder, max }) {
      const params = new URLSearchParams({ $top: String(Math.min(max, 100)), $select: "from" });
      let next = `/me/mailFolders/${FOLDERS[folder]}/messages?${params}`;
      const senders = [];
      while (next && senders.length < max) {
        const data = await request("GET", next);
        for (const m of data.value ?? []) senders.push(m.from?.emailAddress ?? {});
        next = data["@odata.nextLink"];
      }
      return senders.slice(0, max);
    },

    async getMessage(id) {
      const params = new URLSearchParams({
        $select: "subject,from,toRecipients,receivedDateTime,hasAttachments,body",
      });
      return request("GET", `${messagePath(id)}?${params}`, {
        headers: { Prefer: 'outlook.body-content-type="text"' },
      });
    },

    /** Moves a message and returns its new id (Graph assigns one on move). */
    async moveMessage(id, folder) {
      const moved = await request("POST", `${messagePath(id)}/move`, {
        body: { destinationId: FOLDERS[folder] },
      });
      return moved.id ?? id;
    },

    /** Saves a new email in Drafts. It is never sent. */
    async createDraft({ to, cc = [], subject, body }) {
      const recipients = (list) => list.map((address) => ({ emailAddress: { address } }));
      return request("POST", "/me/messages", {
        body: {
          subject,
          body: { contentType: "Text", content: body },
          toRecipients: recipients(to),
          ...(cc.length ? { ccRecipients: recipients(cc) } : {}),
        },
      });
    },

    /** Saves a reply (or reply all) in Drafts, with `comment` as the text. It is never sent. */
    async createReplyDraft(id, comment, replyAll) {
      return request("POST", `${messagePath(id)}/${replyAll ? "createReplyAll" : "createReply"}`, {
        body: { comment },
      });
    },

    async setRead(id, isRead) {
      await request("PATCH", messagePath(id), { body: { isRead } });
    },
  };
}
