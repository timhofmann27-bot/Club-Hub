import { Navigate } from 'react-router-dom';

/** Alter Pfad /strafenkatalog – der Strafenkatalog liegt jetzt in der Satzung. */
export default function PenaltyCatalog() {
  return <Navigate to="/satzung" replace />;
}
