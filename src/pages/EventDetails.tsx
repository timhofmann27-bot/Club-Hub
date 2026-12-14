import React from "react";
import { useIsAdmin } from "../contexts/AuthContext";
import EventDetailsAdmin from "./EventDetailsAdmin";
import EventDetailsMember from "./EventDetailsMember";

export default function EventDetails() {
  const isAdmin = useIsAdmin();

  if (isAdmin) {
    return <EventDetailsAdmin />;
  } else {
    return <EventDetailsMember />;
  }
}
