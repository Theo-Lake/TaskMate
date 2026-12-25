import request from "supertest";
import app from "../../src/app";
import { createUser, db, resetDatabase, taskBody } from "../helpers/db";

type User = Awaited<ReturnType<typeof createUser>>;
let alice: User;
let bob: User;
let carol: User;

beforeEach(async () => {
    await resetDatabase();
    [alice, bob, carol] = [await createUser(), await createUser(), await createUser()];
});
afterAll(() => db.$disconnect());

type Method = "get" | "post" | "patch" | "delete";
const send = (user: User, method: Method, path: string, body?: object) =>
    request(app)[method](`/api${path}`).set("Authorization", user.bearer).send(body);

describe("reviews", () => {
    const review = (rating: string) => ({ name: "Great help", comment: "On time", rating });

    it("calculates the average rating", async () => {
        const average = async () => (await request(app).get(`/api/reviews/rating/${bob.userID}`)).body.averageRating;
        expect(await average()).toBeNull();
        await send(alice, "post", `/reviews/${bob.userID}`, review("FIVE")).expect(201);
        await send(carol, "post", `/reviews/${bob.userID}`, review("TWO")).expect(201);
        expect(await average()).toBe(3.5);
    });

    it("does not allow reviewing yourself", async () => {
        await send(alice, "post", `/reviews/${alice.userID}`, review("FIVE")).expect(400);
        expect(await db.reviews.count()).toBe(0);
    });

    it("lets only the author edit or delete a review", async () => {
        const { body } = await send(alice, "post", `/reviews/${bob.userID}`, review("FIVE")).expect(201);
        const path = `/reviews/${body.reviewID}`;
        await send(bob, "patch", path, { rating: "ONE" }).expect(403);
        await send(bob, "delete", path).expect(403);
        await send(alice, "patch", path, { rating: "FOUR" }).expect(200);
        expect((await request(app).get(`/api${path}`).expect(200)).body.rating).toBe("FOUR");
        await send(alice, "delete", path).expect(200);
        await request(app).get(`/api${path}`).expect(404);
    });

    it("lists reviews by author and by receiver", async () => {
        await send(alice, "post", `/reviews/${bob.userID}`, review("FIVE")).expect(201);
        const count = async (path: string) => (await request(app).get(`/api/reviews${path}`).expect(200)).body.length;
        expect(await count("")).toBe(1);
        expect(await count(`/published/${alice.userID}`)).toBe(1);
        expect(await count(`/received/${bob.userID}`)).toBe(1);
        expect(await count(`/received/${alice.userID}`)).toBe(0);
    });

    it("returns 404 for unknown reviews and users", async () => {
        await send(alice, "patch", "/reviews/999", { rating: "ONE" }).expect(404);
        await send(alice, "delete", "/reviews/999").expect(404);
        await request(app).get("/api/reviews/rating/999").expect(404);
    });
});

describe("messages", () => {
    let path: string;
    beforeEach(async () => {
        const chat = await db.conversation.create({ data: { user1ID: alice.userID, user2ID: bob.userID } });
        path = `/conversations/${chat.conversationID}/messages`;
    });

    it("delivers messages between the two people in a chat", async () => {
        await send(alice, "post", path, { content: "Hi Bob" }).expect(201);
        await send(bob, "post", path, { content: "Hi Alice" }).expect(201);
        const { body } = await send(alice, "get", path).expect(200);
        expect(body.map((m: { content: string }) => m.content).sort()).toEqual(["Hi Alice", "Hi Bob"]);
    });

    it("does not let anyone else write in the chat", async () => {
        await send(carol, "post", path, { content: "Hello" }).expect(500);
        await send(alice, "post", path, { content: "" }).expect(400);
        expect(await db.message.count()).toBe(0);
    });

    it("lets only the sender delete a message", async () => {
        const { body } = await send(alice, "post", path, { content: "Oops" }).expect(201);
        await send(alice, "get", `${path}/${body.messageID}`).expect(200);
        await send(bob, "delete", `${path}/${body.messageID}`).expect(403);
        await send(alice, "delete", `${path}/${body.messageID}`).expect(200);
        await send(alice, "delete", `${path}/${body.messageID}`).expect(404);
    });

    it("returns 404 for a chat that does not exist", () => send(alice, "get", "/conversations/999").expect(404));
});

describe("hashtags", () => {
    it("creates a hashtag and links it to a task", async () => {
        await send(alice, "post", "/tasks", taskBody()).expect(200);
        await send(alice, "post", "/hashtags", { name: "sofa" });
        const tag = await db.hashtags.findUniqueOrThrow({ where: { name: "sofa" } });
        await send(alice, "patch", `/hashtags/1/add/${tag.hashtagID}`);
        const linked = async () =>
            (await request(app).get("/api/hashtags/allByTaskId/1").expect(200)).body.hashtags;
        expect(await linked()).toEqual([{ hashtagID: tag.hashtagID }]);
        await send(alice, "patch", `/hashtags/1/remove/${tag.hashtagID}`);
        expect(await linked()).toEqual([]);
    });

    it("returns 404 for an unknown hashtag", () => request(app).get("/api/hashtags/id/999").expect(404));
});

describe("users", () => {
    it("updates your own profile but not the password", async () => {
        await send(alice, "patch", "/users/me", { firstName: "Alicia" }).expect(200);
        await send(alice, "patch", "/users/me", { password: "N3wPass!!" }).expect(400);
        const user = await db.user.findUniqueOrThrow({ where: { userID: alice.userID } });
        expect(user.firstName).toBe("Alicia");
        expect(user.password_hash).toBe(alice.password_hash);
    });

    it("deletes your own account", async () => {
        await send(alice, "delete", "/users/me").expect(200);
        await request(app).get(`/api/users/${alice.userID}`).expect(404);
    });

    it("reports that the service is healthy", () => request(app).get("/health").expect(200));
});
