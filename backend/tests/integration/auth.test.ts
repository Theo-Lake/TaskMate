import request from "supertest";
import nodemailer from "nodemailer";
import app from "../../src/app";
import { createUser, db, PASSWORD, resetDatabase } from "../helpers/db";

const sendMail = (nodemailer as any).sendMail as jest.Mock;

beforeEach(async () => {
    sendMail.mockClear();
    await resetDatabase();
});
afterAll(() => db.$disconnect());

const newUser = {
    username: "theo",
    firstName: "Theo",
    lastName: "Lago",
    universityID: 12345,
    email: "theo@example.com",
    password: PASSWORD,
    occupation: "Student",
};
const login = (body: object) => request(app).post("/api/auth/login").send(body);

describe("sign-up and email verification", () => {
    it("registers, verifies the email and then allows login", async () => {
        const created = await request(app).post("/api/users").send(newUser).expect(201);
        expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: newUser.email }));
        await login({ email: newUser.email, password: PASSWORD }).expect(403);

        const { token } = await db.emailVerificationToken.findFirstOrThrow();
        await request(app).post(`/api/auth/verifyEmail/${created.body.userID}`).send({ token }).expect(200);

        const res = await login({ email: newUser.email, password: PASSWORD }).expect(200);
        expect(res.body).toMatchObject({
            userID: created.body.userID,
            accessToken: expect.any(String),
            refreshToken: expect.any(String),
        });
    });

    it("stores a hash instead of the password", async () => {
        await request(app).post("/api/users").send(newUser).expect(201);
        const user = await db.user.findUniqueOrThrow({ where: { username: "theo" } });
        expect(user.password_hash).not.toBe(PASSWORD);
        expect(user.password_hash).toMatch(/^\$2[aby]\$/);
    });

    it("rejects a username or email that is already in use", async () => {
        await request(app).post("/api/users").send(newUser).expect(201);
        await request(app)
            .post("/api/users")
            .send({ ...newUser, email: "other@example.com", universityID: 2 })
            .expect(409);
    });

    it("rejects invalid data", async () => {
        await request(app).post("/api/users").send({ ...newUser, password: "weak" }).expect(400);
        expect(await db.user.count({ where: { username: "theo" } })).toBe(0);
    });

    it("rejects an expired token and one that belongs to another user", async () => {
        const user = await createUser({ emailVerified: false });
        const other = await createUser({ emailVerified: false });
        await db.emailVerificationToken.create({
            data: { userID: user.userID, token: "expired", expiresAt: new Date(Date.now() - 1000) },
        });
        await db.emailVerificationToken.create({
            data: { userID: other.userID, token: "others", expiresAt: new Date(Date.now() + 60000) },
        });

        for (const token of ["expired", "others"]) {
            await request(app).post(`/api/auth/verifyEmail/${user.userID}`).send({ token }).expect(400);
        }
        const after = await db.user.findUniqueOrThrow({ where: { userID: user.userID } });
        expect(after.emailVerified).toBe(false);
    });
});

describe("login and sessions", () => {
    it("rejects a wrong password and an unknown user", async () => {
        const user = await createUser();
        await login({ email: user.email, password: "Wr0ngPass!" }).expect(401);
        await login({ email: "nobody@example.com", password: PASSWORD }).expect(404);
    });

    it("rotates the refresh token, so the old one stops working", async () => {
        const user = await createUser();
        const { body } = await login({ email: user.email, password: PASSWORD }).expect(200);
        // JWTs created in the same second are identical, so wait for the next one.
        await new Promise((resolve) => setTimeout(resolve, 1100));

        const refreshed = await request(app)
            .post("/api/auth/refresh")
            .send({ refreshToken: body.refreshToken })
            .expect(200);
        expect(refreshed.body.refreshToken).not.toBe(body.refreshToken);
        await request(app).post("/api/auth/refresh").send({ refreshToken: body.refreshToken }).expect(401);
    });

    it("ends the session on logout", async () => {
        const user = await createUser();
        const { body } = await login({ email: user.email, password: PASSWORD }).expect(200);
        await request(app).post("/api/auth/logout").send({ refreshToken: body.refreshToken }).expect(200);
        await request(app).post("/api/auth/refresh").send({ refreshToken: body.refreshToken }).expect(401);
    });

    it("rejects a refresh without a token", () => request(app).post("/api/auth/refresh").send({}).expect(401));
});

describe("password reset", () => {
    it("changes the password and uses the token only once", async () => {
        const user = await createUser();
        await request(app).post("/api/auth/requestPasswordReset").send({ email: user.email }).expect(200);
        const { token } = await db.emailVerificationToken.findFirstOrThrow();

        await request(app).post("/api/auth/resetPassword").send({ token, newPassword: "N3wPass!!" }).expect(200);
        await login({ email: user.email, password: PASSWORD }).expect(401);
        await login({ email: user.email, password: "N3wPass!!" }).expect(200);
        await request(app).post("/api/auth/resetPassword").send({ token, newPassword: "An0ther!!" }).expect(400);
    });

    it("does not reveal whether an email is registered", async () => {
        const user = await createUser();
        const known = await request(app).post("/api/auth/requestPasswordReset").send({ email: user.email });
        const unknown = await request(app).post("/api/auth/requestPasswordReset").send({ email: "no@example.com" });
        expect(unknown.status).toBe(known.status);
        expect(unknown.body).toEqual(known.body);
        expect(sendMail).toHaveBeenCalledTimes(1);
    });
});
