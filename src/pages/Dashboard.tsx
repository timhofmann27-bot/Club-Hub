import React, { Suspense } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";

const PersonDashboard = React.lazy(() => import("./PersonDashboard"));

/**
 * Startseite „Aktionen“ – für Mitglieder und Admins gleich. Die frühere
 * Orga-Ansicht ist jetzt die eigene Seite /orga; alte Links
 * (/?admin=1, ?section=suggestions, ?bearbeiten=<id>) werden umgeleitet.
 */
export default function Dashboard() {
  const [searchParams] = useSearchParams();
  const { isAdmin } = useAuth();

  if (isAdmin) {
    const editId = searchParams.get("bearbeiten");
    if (editId && /^\d+$/.test(editId)) return <Navigate to={`/events/${editId}?bearbeiten=1`} replace />;
    if (searchParams.get("section") === "suggestions") return <Navigate to="/orga#vorschlaege" replace />;
    if (searchParams.get("admin") === "1") return <Navigate to="/orga" replace />;
  }

  return (
    <Suspense fallback={<div className="p-8 text-center text-text-dim">Lade Übersicht …</div>}>
      <PersonDashboard />
    </Suspense>
  );
}
