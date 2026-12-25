import { EventSchema } from "../../src/middleware/validation/schemas/events";
import { HashtagSchema } from "../../src/middleware/validation/schemas/hashtags";
import { MessageSchema } from "../../src/middleware/validation/schemas/messages";
import { ReviewSchema } from "../../src/middleware/validation/schemas/reviews";
import { TaskSchema, TaskUpdateSchema } from "../../src/middleware/validation/schemas/tasks";
import { UserSchema } from "../../src/middleware/validation/schemas/users";
import { eventBody, taskBody } from "../helpers/db";

const user = {
    username: "theo",
    firstName: "Theo",
    lastName: "O'Neil-Lago",
    universityID: 12345,
    email: "theo@example.com",
    password: "Passw0rd!",
};

describe("UserSchema", () => {
    it("accepts a valid user", () => expect(UserSchema.safeParse(user).success).toBe(true));

    it.each([
        ["no uppercase letter", "passw0rd!"],
        ["no lowercase letter", "PASSW0RD!"],
        ["no number", "Password!"],
        ["no special character", "Passw0rdd"],
        ["too short", "Pa0!"],
        ["too long", "Passw0rd!Passw0rd!Passw0rd!"],
    ])("rejects a password with %s", (_reason, password) => {
        expect(UserSchema.safeParse({ ...user, password }).success).toBe(false);
    });

    it("rejects an invalid email and a name with digits", () => {
        expect(UserSchema.safeParse({ ...user, email: "theo" }).success).toBe(false);
        expect(UserSchema.safeParse({ ...user, firstName: "Th3o" }).success).toBe(false);
    });
});

describe("TaskSchema", () => {
    it("accepts a valid task", () => expect(TaskSchema.safeParse(taskBody()).success).toBe(true));

    it.each([
        ["a zero payment", { payment: 0 }],
        ["a negative payment", { payment: -5 }],
        ["a payment over the limit", { payment: 1000.01 }],
        ["a due date in the past", { dueDate: "2020-01-01" }],
        ["an unknown type", { type: "homework" }],
        ["no people required", { peopleRequired: 0 }],
        ["an invalid image URL", { images: ["not a url"] }],
    ])("rejects %s", (_reason, change) => {
        expect(TaskSchema.safeParse(taskBody(change)).success).toBe(false);
    });

    it("allows partial updates but still checks the values", () => {
        expect(TaskUpdateSchema.safeParse({ payment: 30 }).success).toBe(true);
        expect(TaskUpdateSchema.safeParse({ payment: -30 }).success).toBe(false);
    });
});

describe("other schemas", () => {
    it("validates events", () => {
        expect(EventSchema.safeParse(eventBody()).success).toBe(true);
        expect(EventSchema.safeParse(eventBody({ dueDate: "2020-01-01" })).success).toBe(false);
    });

    it("validates reviews, messages and hashtags", () => {
        const review = { name: "Great help", comment: "On time", rating: "FIVE" };
        expect(ReviewSchema.safeParse(review).success).toBe(true);
        expect(ReviewSchema.safeParse({ ...review, rating: "SIX" }).success).toBe(false);
        expect(MessageSchema.safeParse({ content: "" }).success).toBe(false);
        expect(HashtagSchema.safeParse({ name: "a".repeat(31) }).success).toBe(false);
    });
});
