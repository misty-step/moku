// A throwaway mailbox for the browser run, so sign-in is tested with a link
// that really travelled by email. Uses mail.tm's public API.
const api = "https://api.mail.tm";
const call = async (path: string, init: RequestInit = {}) =>
  (await (
    await fetch(api + path, {
      ...init,
      headers: { "content-type": "application/json", ...init.headers },
    })
  ).json()) as any;

export async function mailbox() {
  // Test the actual messages handed to the send_email binding without
  // requiring an external mailbox or sending real mail from a local Worker.
  const port = process.env.MOKU_LOCAL_OUTBOX_PORT;
  if (port && /^\d+$/.test(port)) {
    const url =
      "http://127.0.0.1:" +
      port +
      "/cdn-cgi/local/explorer/api/local/email/sending";
    const address = crypto.randomUUID() + "@example.invalid";
    const seen = new Set<string>();
    return {
      address,
      async link() {
        for (let i = 0; i < 40; i++) {
          const { result } = (await (await fetch(url)).json()) as {
            result: { to: string[]; messageId: string }[];
          };
          const mail = result.find(
            (m) => m.to.includes(address) && !seen.has(m.messageId),
          );
          if (mail) {
            seen.add(mail.messageId);
            const detail = (await (
              await fetch(
                url + "?email_id=" + encodeURIComponent(mail.messageId),
              )
            ).json()) as { result: { text: string } };
            return detail.result.text.match(/https?:\/\/\S+/)![0];
          }
          await new Promise((done) => setTimeout(done, 500));
        }
        throw new Error("No sign-in message in the local Worker outbox");
      },
    };
  }
  const domains = await call("/domains");
  const address = `t${crypto.randomUUID().slice(0, 12)}@${(domains["hydra:member"] ?? domains)[0].domain}`;
  const password = crypto.randomUUID();
  const body = JSON.stringify({ address, password });
  await call("/accounts", { method: "POST", body });
  const { token } = await call("/token", { method: "POST", body });
  const headers = { authorization: "Bearer " + token };
  let read = 0;
  return {
    address,
    /** The link in the next message to arrive. */
    async link() {
      for (let i = 0; i < 40; i++) {
        const list = await call("/messages", { headers });
        const all = list["hydra:member"] ?? list;
        if (all.length > read) {
          read = all.length;
          const mail = await call("/messages/" + all[0].id, { headers });
          return (mail.text as string).match(/https?:\/\/\S+/)![0];
        }
        await new Promise((done) => setTimeout(done, 3000));
      }
      throw new Error("No sign-in email arrived at " + address);
    },
  };
}
