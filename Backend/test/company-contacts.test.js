import test from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";
import { companyContactOptions, permanentCompanyContact, selectedCompanyContact } from "../contacts/routes.js";

function contactDatabase(contacts) {
  const records = new Map(contacts.map((contact) => [contact._id.toString(), contact]));
  return {
    collection(name) {
      assert.equal(name, "company_contacts");
      const cursor = { sort: () => cursor, limit: () => cursor, toArray: async () => contacts };
      return { createIndex: async () => {}, find: () => cursor, findOne: async ({ _id }) => records.get(_id.toString()) || null };
    },
  };
}

test("new documents preselect up to three recent contacts and fill a spare slot with the permanent number", async () => {
  const contacts = [1, 4, 2, 3].map((day) => ({
    _id: new ObjectId(), label: `Office ${day}`, phone: `+91 98765 4321${day}`, createdAt: new Date(Date.UTC(2026, 0, day)),
  }));
  const options = await companyContactOptions(contactDatabase(contacts));
  assert.deepEqual(options.defaultCompanyContactIds, [contacts[1], contacts[3], contacts[2]].map(({ _id }) => _id.toString()));
  const fewer = await companyContactOptions(contactDatabase(contacts.slice(0, 1)));
  assert.deepEqual(fewer.defaultCompanyContactIds, ["permanent", contacts[0]._id.toString()]);
});

test("company document contacts accept up to three distinct saved numbers", async () => {
  const first = { _id: new ObjectId(), phone: "+91 98765 43210" };
  const second = { _id: new ObjectId(), phone: "+91 98765 43211" };
  const selected = await selectedCompanyContact(contactDatabase([first, second]), {
    companyContactIds: ["permanent", first._id.toString(), second._id.toString()],
  });
  assert.deepEqual(selected.companyContactIds, ["permanent", first._id.toString(), second._id.toString()]);
  assert.deepEqual(selected.companyPhones, [permanentCompanyContact.phone, first.phone, second.phone]);
  assert.equal(selected.companyPhone, selected.companyPhones.join(" / "));
  assert.equal(selected.companyContactId, "permanent");
});

test("company document contacts reject empty, duplicate, and over-limit selections", async () => {
  const first = { _id: new ObjectId(), phone: "+91 98765 43210" };
  const second = { _id: new ObjectId(), phone: "+91 98765 43211" };
  const db = contactDatabase([first, second]);
  for (const companyContactIds of [
    ["", first._id.toString()],
    [first._id.toString(), first._id.toString()],
    ["permanent", first._id.toString(), second._id.toString(), "another"],
  ]) {
    await assert.rejects(
      selectedCompanyContact(db, { companyContactIds }),
      (error) => error.status === 400 && Boolean(error.details.errors.companyContactIds),
    );
  }
});

test("legacy single-contact documents keep working and preserve deleted-contact snapshots", async () => {
  const contactId = new ObjectId().toString();
  const fromLegacyRequest = await selectedCompanyContact(contactDatabase([]), {
    companyContactId: contactId,
  }, { companyContactId: contactId, companyPhone: "+91 98765 43210" });
  assert.deepEqual(fromLegacyRequest.companyContactIds, [contactId]);
  assert.deepEqual(fromLegacyRequest.companyPhones, ["+91 98765 43210"]);
  assert.equal(fromLegacyRequest.companyPhone, "+91 98765 43210");

  const fromExistingDocument = await selectedCompanyContact(contactDatabase([]), {}, {
    companyContactIds: ["permanent", contactId],
    companyPhones: [permanentCompanyContact.phone, "+91 98765 43210"],
  });
  assert.deepEqual(fromExistingDocument.companyPhones, [permanentCompanyContact.phone, "+91 98765 43210"]);
});
