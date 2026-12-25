import { redirect } from "next/navigation";

// The issues panel is now a common panel outside Courier.
export default function CourierIssuesRedirect() {
  redirect("/issues");
}
