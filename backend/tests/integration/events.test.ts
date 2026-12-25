import request from "supertest";
import app from "../../src/app";
import { createUser, db, eventBody, resetDatabase } from "../helpers/db";

type User = Awaited<ReturnType<typeof createUser>>;
let host: User;
let guest: User;
let stranger: User;

beforeEach(async () => {
    await resetDatabase();
    [host, guest, stranger] = [await createUser(), await createUser(), await createUser()];
});
afterAll(() => db.$disconnect());

type Method = "get" | "post" | "put" | "patch" | "delete";
const send = (user: User, method: Method, path: string, body?: object) =>
    request(app)[method](`/api/events${path}`).set("Authorization", user.bearer).send(body);

async function createEvent() {
    await send(host, "post", "/", eventBody()).expect(200);
    return (await db.event.findFirstOrThrow()).eventID;
}

it("creates, lists, edits and deletes an event", async () => {
    const id = await createEvent();
    expect((await request(app).get("/api/events").expect(200)).body.events).toHaveLength(1);
    await request(app).get(`/api/events/byEventID/${id}`).expect(200);
    await request(app).get(`/api/events/byPublisherID/${host.userID}`).expect(200);

    await send(host, "patch", `/${id}`, { location: "Pitch 2" }).expect(200);
    await send(host, "patch", `/${id}/status`, { status: "complete" }).expect(200);
    const event = await db.event.findUniqueOrThrow({ where: { eventID: id } });
    expect(event).toMatchObject({ location: "Pitch 2", status: "complete" });
    expect(event.completedDate).not.toBeNull();

    await send(host, "delete", `/${id}`).expect(200);
    expect(await db.event.count()).toBe(0);
});

it("accepts a guest and opens a chat, then removes both when the guest leaves", async () => {
    const id = await createEvent();
    await send(guest, "post", `/${id}/apply`).expect(200);
    await send(host, "put", `/${id}/apply/${guest.userID}/accept`).expect(200);
    expect(await db.eventAssignment.findFirstOrThrow()).toMatchObject({ status: "accepted" });
    expect(await db.conversation.count({ where: { eventID: id } })).toBe(1);

    await send(guest, "delete", `/${id}/apply/${guest.userID}`).expect(200);
    expect(await db.eventAssignment.count()).toBe(0);
    expect(await db.conversation.count()).toBe(0);
});

it("lists and rejects applications", async () => {
    const id = await createEvent();
    await send(guest, "post", `/${id}/apply`).expect(200);
    const byEvent = await request(app).get(`/api/events/assignments/byEventId/${id}`).expect(200);
    expect(byEvent.body.eventAssignment).toHaveLength(1);
    const all = await request(app).get("/api/events/assignments").expect(200);
    expect(all.body.eventAssignments).toHaveLength(1);

    await send(host, "put", `/${id}/apply/${guest.userID}/reject`).expect(200);
    expect(await db.eventAssignment.count()).toBe(0);
});

it("prevents applying twice or to your own event", async () => {
    const id = await createEvent();
    await send(guest, "post", `/${id}/apply`).expect(200);
    await send(guest, "post", `/${id}/apply`).expect(500);
    await send(host, "post", `/${id}/apply`).expect(500);
    expect(await db.eventAssignment.count()).toBe(1);
});

const hostOnly: [Method, string, object?][] = [
    ["patch", "", { location: "Elsewhere" }],
    ["patch", "/status", { status: "cancelled" }],
    ["put", "/apply/3/accept"],
    ["put", "/apply/3/reject"],
    ["delete", ""],
];

it("lets only the host manage an event", async () => {
    const id = await createEvent();
    await send(guest, "post", `/${id}/apply`).expect(200);
    for (const [method, path, body] of hostOnly) {
        await send(stranger, method, `/${id}${path}`, body).expect(403);
    }
    await send(stranger, "delete", `/${id}/apply/${guest.userID}`).expect(403);
    expect(await db.event.count()).toBe(1);
});

it("returns 404 for an event that does not exist", async () => {
    for (const [method, path, body] of hostOnly) {
        await send(host, method, `/999${path}`, body).expect(404);
    }
});

it("rejects invalid data and requests without a login", async () => {
    await send(host, "post", "/", eventBody({ dueDate: "2020-01-01" })).expect(400);
    await request(app).post("/api/events").send(eventBody()).expect(401);
    expect(await db.event.count()).toBe(0);
});
