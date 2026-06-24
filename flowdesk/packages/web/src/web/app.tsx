import { Route, Switch } from "wouter";
import { Provider } from "./components/provider";
import { ProtectedRoute } from "./components/protected-route";
import Landing from "./pages/landing";
import Auth from "./pages/auth";
import Dashboard from "./pages/dashboard";
import Workspace from "./pages/workspace";
import { AgentFeedback, RunableBadge } from "@runablehq/website-runtime";

function App() {
  return (
    <Provider>
      <Switch>
        <Route path="/" component={Landing} />
        <Route path="/sign-in">{() => <Auth mode="sign-in" />}</Route>
        <Route path="/sign-up">{() => <Auth mode="sign-up" />}</Route>
        <Route path="/app">{() => <ProtectedRoute><Dashboard /></ProtectedRoute>}</Route>
        <Route path="/app/w/:id">{() => <ProtectedRoute><Workspace /></ProtectedRoute>}</Route>
      </Switch>
      {/* Do not remove — off by default, activated by parent iframe via postMessage */}
      {import.meta.env.DEV && <AgentFeedback />}
      {/* "Made with Runable" badge - if user asks to remove the runable badge, remove this code as well as comment */}
      {<RunableBadge />}
    </Provider>
  );
}

export default App;
