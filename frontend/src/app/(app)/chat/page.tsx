import { redirect } from "next/navigation";

export default function ChatPage(): never {
  redirect("/ask");
}
