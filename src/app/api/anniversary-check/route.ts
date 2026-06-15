import { prisma } from "@/lib/db";
import { apiHandler, requireUser } from "@/lib/auth";
import { sendNotificationToPartner } from "@/lib/notify";

export async function GET() {
  return apiHandler(async () => {
    const me = await requireUser();
    const today = new Date().toISOString().slice(0, 10);
    const anniversaries = await prisma.anniversary.findMany({
      where: { coupleId: me.coupleId },
    });

    const todayItems = anniversaries.filter((a) => {
      if (a.repeat) {
        return a.date.slice(5) === today.slice(5);
      }
      return a.date === today;
    });

    if (todayItems.length > 0) {
      sendNotificationToPartner(me.id, "anniversary", {
        title: `今天是 ${todayItems[0].name} 💕`,
        body: todayItems.map((a) => `${a.emoji || "🎂"} ${a.name}`).join("、"),
        tag: "anniversary",
      }).catch(() => {});
    }

    return { today: todayItems, ok: true };
  });
}