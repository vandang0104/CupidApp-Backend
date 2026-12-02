import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Redirect, Route, Router, Switch } from "wouter";
import { AuthProvider, useAuth } from "./auth";
import { Layout } from "./components/Layout";
import { Loading, UiProvider } from "./components/ui";
import { DashboardPage } from "./pages/DashboardPage";
import { LoginPage } from "./pages/LoginPage";
import { MatchesPage } from "./pages/MatchesPage";
import { PostsPage } from "./pages/PostsPage";
import { UserDetailPage } from "./pages/UserDetailPage";
import { UsersPage } from "./pages/UsersPage";
import "./styles.css";

function App() {
  const { me, checking } = useAuth();
  if (checking) return <Loading text="Đang kiểm tra phiên đăng nhập..." />;
  if (!me) return <LoginPage />;
  return (
    <Layout>
      <Switch>
        <Route path="/" component={DashboardPage} />
        <Route path="/users" component={UsersPage} />
        <Route path="/users/:id">{(params) => <UserDetailPage id={params.id} />}</Route>
        <Route path="/posts" component={PostsPage} />
        <Route path="/matches" component={MatchesPage} />
        <Route>
          <Redirect to="/" />
        </Route>
      </Switch>
    </Layout>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* Trang nằm dưới /admin (Express phục vụ tĩnh, cùng tên miền với API). */}
    <Router base="/admin">
      <UiProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </UiProvider>
    </Router>
  </StrictMode>,
);
