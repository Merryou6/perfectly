import type {
  AuthSession, ChangePasswordInput, LoginInput, RegisterInput, UpdateProfileInput,
} from "@perfectly/contracts";
import { fixtureTime, type MockAccount, type MockState } from "./fixtures";
import { body, inputText, MockError, sessionAccount, type MockRoute } from "./router";

function issueSession(state: MockState, account: MockAccount): AuthSession {
  const token = `mock-${state.nextId++}`;
  const expiresIn = 7 * 24 * 60 * 60;
  state.sessions[token] = { userId: account.user.id, expiresAt: Date.now() + expiresIn * 1000 };
  return { token, expiresIn, user: account.user };
}

function validatePassword(value: string) {
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/];
  if (typeof value !== "string" || value.length < 8 || value.length > 72 ||
      classes.filter((pattern) => pattern.test(value)).length < 2) {
    throw new MockError(400, "密码长度为 8–72 个字符，且至少包含两类字符");
  }
}

export const authRoutes: MockRoute[] = [
  ["POST", /^\/auth\/login$/, ({ state, request }) => {
    const { username, password } = body<LoginInput>(request);
    const name = inputText(username, 32, "用户名");
    if (typeof password !== "string" || password.length > 72) throw new MockError(400, "密码参数不合法");
    const account = state.accounts.find(({ user }) => user.username === name);
    if (!account || account.password !== password) throw new MockError(401, "用户名或密码错误");
    if (account.user.status !== "ACTIVE") throw new MockError(401, "账号当前不可用");
    return issueSession(state, account);
  }],
  ["POST", /^\/auth\/register$/, ({ state, request }) => {
    const { username, password, displayName } = body<RegisterInput>(request);
    const name = inputText(username, 32, "用户名");
    if (name.length < 3) throw new MockError(400, "用户名至少需要 3 个字符");
    validatePassword(password);
    if (state.accounts.some(({ user }) => user.username === name)) throw new MockError(409, "用户名已被占用");
    const nickname = displayName == null ? name : inputText(displayName, 32, "昵称") || name;
    const account: MockAccount = {
      password,
      user: {
        id: state.nextId++, username: name, displayName: nickname, role: "USER",
        status: "ACTIVE", avatarUrl: null, createdAt: fixtureTime,
      },
    };
    state.accounts.push(account);
    return issueSession(state, account);
  }],
  ["GET", /^\/auth\/me$/, (context) => sessionAccount(context).account.user],
  ["POST", /^\/auth\/logout$/, (context) => {
    delete context.state.sessions[sessionAccount(context).token];
    return null;
  }],
  ["PATCH", /^\/users\/me$/, (context) => {
    const { user } = sessionAccount(context).account;
    const { displayName, avatarUrl } = body<UpdateProfileInput>(context.request);
    if (displayName === undefined && avatarUrl === undefined) throw new MockError(400, "没有需要更新的资料");
    const nickname = displayName === undefined ? user.displayName : inputText(displayName, 32, "昵称");
    if (!nickname) throw new MockError(400, "昵称不能为空");
    const avatar = avatarUrl === undefined || avatarUrl === null
      ? avatarUrl : inputText(avatarUrl, 255, "头像地址");
    Object.assign(user, { displayName: nickname, avatarUrl: avatar === undefined ? user.avatarUrl : avatar });
    for (const post of context.state.posts) {
      if (post.author.id === user.id) {
        post.author = { id: user.id, username: user.username, displayName: user.displayName, avatarUrl: user.avatarUrl };
      }
    }
    return user;
  }],
  ["PATCH", /^\/users\/me\/password$/, (context) => {
    const { state, request } = context;
    const { account } = sessionAccount(context);
    const { oldPassword, newPassword } = body<ChangePasswordInput>(request);
    validatePassword(newPassword);
    if (oldPassword !== account.password) throw new MockError(400, "原密码不正确");
    if (newPassword === oldPassword) throw new MockError(400, "新密码不能与原密码相同");
    account.password = newPassword;
    for (const [token, session] of Object.entries(state.sessions)) {
      if (session.userId === account.user.id) delete state.sessions[token];
    }
    return issueSession(state, account);
  }],
];
