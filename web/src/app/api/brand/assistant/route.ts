import { requireBrand } from "@/server/current-user";
import { handle, parseBody } from "@/server/http";
import { askAssistant, assistantInput } from "@/server/services/fabric-assistant";

export const maxDuration = 120;

/** The fabric assistant's next message: {lang, messages, image?} → {reply, fabrics: [{id, why}], quickReplies}. */
export const POST = handle(async (req: Request) => {
  await requireBrand();
  return askAssistant(await parseBody(req, assistantInput));
});
