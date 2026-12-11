import { permanentCompanyPhone } from "../../../shared/companyContacts.js";

export default function CompanyContactFields({ className, companyContactIds, contacts = [], savedPhones = [], error, onChange, onFocus }) {
  return companyContactIds.map((contactId, index) => {
    const contact = contacts.find((item) => item._id === contactId);
    const savedPhone = savedPhones[index] || (contactId === "permanent" ? permanentCompanyPhone : "");
    const missingContact = contactId && !contact;
    return (
      <label className={className} key={index}>
        <span>Company contact number {index + 1}{index === 0 ? " *" : ""}</span>
        <select
          name={`companyContactIds.${index}`}
          value={contactId}
          required={index === 0}
          aria-invalid={index === 0 && Boolean(error)}
          onFocus={onFocus}
          onChange={(event) => onChange(index, event.target.value)}
        >
          {index > 0 && <option value="">No additional number</option>}
          {contacts.map((item) => (
            <option
              key={item._id}
              value={item._id}
              disabled={item._id !== contactId && companyContactIds.some((selected, selectedIndex) => selectedIndex !== index && selected === item._id)}
            >
              {item.label} · {item.phone}
            </option>
          ))}
          {missingContact && <option value={contactId}>Saved contact{savedPhone ? ` · ${savedPhone}` : ""}</option>}
        </select>
        {index === 0 && error && <small role="alert">{error}</small>}
      </label>
    );
  });
}
