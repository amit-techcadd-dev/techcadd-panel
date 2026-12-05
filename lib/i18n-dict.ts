// The panel's own words in Hindi and Punjabi (Gurmukhi): the menu, page titles, buttons, table headings and common
// labels. Matched on a whole piece of text, exactly as shown in English; names, numbers and what people typed are never
// translated. English → [Hindi, Punjabi].
const D: Record<string, [string, string]> = {
  // menu groups
  Overview: ['अवलोकन', 'ਝਲਕ'], Teaching: ['शिक्षण', 'ਪੜ੍ਹਾਈ'], 'Requests from Trainers': ['ट्रेनर के अनुरोध', 'ਟ੍ਰੇਨਰ ਦੀਆਂ ਬੇਨਤੀਆਂ'], Admissions: ['प्रवेश', 'ਦਾਖਲੇ'], 'RM Team': ['आरएम टीम', 'ਆਰਐਮ ਟੀਮ'], Documents: ['दस्तावेज़', 'ਦਸਤਾਵੇਜ਼'], Events: ['कार्यक्रम', 'ਸਮਾਗਮ'],
  Reports: ['रिपोर्ट', 'ਰਿਪੋਰਟਾਂ'], Management: ['प्रबंधन', 'ਪ੍ਰਬੰਧ'], Administration: ['प्रशासन', 'ਪ੍ਰਸ਼ਾਸਨ'],
  // menu
  Dashboard: ['डैशबोर्ड', 'ਡੈਸ਼ਬੋਰਡ'], Overdues: ['बकाया', 'ਬਕਾਇਆ'], 'Help Desk': ['हेल्प डेस्क', 'ਹੈਲਪ ਡੈਸਕ'], 'My Tickets': ['मेरे टिकट', 'ਮੇਰੀਆਂ ਟਿਕਟਾਂ'],
  'My Classes': ['मेरी कक्षाएँ', 'ਮੇਰੀਆਂ ਕਲਾਸਾਂ'], 'Class Management': ['कक्षा प्रबंधन', 'ਕਲਾਸ ਪ੍ਰਬੰਧ'], Trainers: ['ट्रेनर', 'ਟ੍ਰੇਨਰ'], 'Project Help': ['प्रोजेक्ट सहायता', 'ਪ੍ਰੋਜੈਕਟ ਮਦਦ'],
  'Random Call': ['रैंडम कॉल', 'ਰੈਂਡਮ ਕਾਲ'], Leads: ['लीड्स', 'ਲੀਡਾਂ'], 'Web Leads': ['वेब लीड्स', 'ਵੈੱਬ ਲੀਡਾਂ'], 'Lead Categories': ['लीड श्रेणियाँ', 'ਲੀਡ ਸ਼੍ਰੇਣੀਆਂ'],
  'My Leads': ['मेरी लीड्स', 'ਮੇਰੀਆਂ ਲੀਡਾਂ'], 'Lead Distribution': ['लीड वितरण', 'ਲੀਡ ਵੰਡ'], 'Visited Enquiry': ['आई हुई पूछताछ', 'ਆਈ ਪੁੱਛਗਿੱਛ'],
  Registration: ['पंजीकरण', 'ਰਜਿਸਟ੍ਰੇਸ਼ਨ'], 'Enquiry Update': ['पूछताछ अपडेट', 'ਪੁੱਛਗਿੱਛ ਅੱਪਡੇਟ'], 'Transfer Requests': ['ट्रांसफर अनुरोध', 'ਤਬਾਦਲਾ ਬੇਨਤੀਆਂ'],
  'Class Requests': ['कक्षा अनुरोध', 'ਕਲਾਸ ਬੇਨਤੀਆਂ'], 'Student Requests': ['छात्र अनुरोध', 'ਵਿਦਿਆਰਥੀ ਬੇਨਤੀਆਂ'], 'Certificate Requests': ['प्रमाणपत्र अनुरोध', 'ਸਰਟੀਫਿਕੇਟ ਬੇਨਤੀਆਂ'],
  'Issue Certificate': ['प्रमाणपत्र जारी करें', 'ਸਰਟੀਫਿਕੇਟ ਜਾਰੀ ਕਰੋ'], 'Print Certificates': ['प्रमाणपत्र प्रिंट', 'ਸਰਟੀਫਿਕੇਟ ਪ੍ਰਿੰਟ'], 'Internship Requests': ['इंटर्नशिप अनुरोध', 'ਇੰਟਰਨਸ਼ਿਪ ਬੇਨਤੀਆਂ'],
  'Internship Complete': ['इंटर्नशिप पूर्ण', 'ਇੰਟਰਨਸ਼ਿਪ ਪੂਰੀ'], 'Letter Templates': ['पत्र टेम्पलेट', 'ਪੱਤਰ ਟੈਂਪਲੇਟ'], 'Seminars & Workshops': ['सेमिनार और कार्यशालाएँ', 'ਸੈਮੀਨਾਰ ਤੇ ਵਰਕਸ਼ਾਪਾਂ'], 'Campus Connect': ['कैंपस कनेक्ट', 'ਕੈਂਪਸ ਕਨੈਕਟ'], 'College Leads': ['कॉलेज लीड्स', 'ਕਾਲਜ ਲੀਡਜ਼'],
  'Certificate Designs': ['प्रमाणपत्र डिज़ाइन', 'ਸਰਟੀਫਿਕੇਟ ਡਿਜ਼ਾਈਨ'], Collections: ['वसूली', 'ਉਗਰਾਹੀ'], Expenses: ['खर्चे', 'ਖਰਚੇ'], Graphs: ['ग्राफ़', 'ਗ੍ਰਾਫ਼'],
  Compare: ['तुलना', 'ਤੁਲਨਾ'], Leaderboards: ['लीडरबोर्ड', 'ਲੀਡਰਬੋਰਡ'], Calendar: ['कैलेंडर', 'ਕੈਲੰਡਰ'], Fees: ['फीस', 'ਫੀਸ'], Students: ['छात्र', 'ਵਿਦਿਆਰਥੀ'],
  Courses: ['कोर्स', 'ਕੋਰਸ'], 'Course Categories': ['कोर्स श्रेणियाँ', 'ਕੋਰਸ ਸ਼੍ਰੇਣੀਆਂ'], Announcements: ['घोषणाएँ', 'ਐਲਾਨ'], 'Master Classes': ['मास्टर क्लास', 'ਮਾਸਟਰ ਕਲਾਸ'], 'Message Templates': ['संदेश टेम्पलेट', 'ਸੁਨੇਹਾ ਟੈਂਪਲੇਟ'],
  'Bulk WhatsApp': ['बल्क व्हाट्सऐप', 'ਬਲਕ ਵਟਸਐਪ'], 'Users & Staff': ['उपयोगकर्ता और स्टाफ़', 'ਯੂਜ਼ਰ ਤੇ ਸਟਾਫ਼'], 'Roles & Permissions': ['भूमिकाएँ और अनुमतियाँ', 'ਭੂਮਿਕਾਵਾਂ ਤੇ ਇਜਾਜ਼ਤਾਂ'],
  Branches: ['शाखाएँ', 'ਸ਼ਾਖਾਵਾਂ'], Logs: ['लॉग', 'ਲੌਗ'], 'Sign-in Security': ['साइन-इन सुरक्षा', 'ਸਾਈਨ-ਇਨ ਸੁਰੱਖਿਆ'], 'Recycle Bin': ['रीसायकल बिन', 'ਰੀਸਾਈਕਲ ਬਿਨ'],
  'Old System Import': ['पुराने सिस्टम से आयात', 'ਪੁਰਾਣੇ ਸਿਸਟਮ ਤੋਂ ਆਯਾਤ'], 'Bulk Upload': ['बल्क अपलोड', 'ਬਲਕ ਅੱਪਲੋਡ'], Settings: ['सेटिंग्स', 'ਸੈਟਿੰਗਾਂ'],
  'Customise menu': ['मेनू बदलें', 'ਮੀਨੂ ਬਦਲੋ'], Workspace: ['कार्यस्थान', 'ਕਾਰਜ ਖੇਤਰ'],
  // buttons
  Add: ['जोड़ें', 'ਜੋੜੋ'], Save: ['सहेजें', 'ਸੰਭਾਲੋ'], Cancel: ['रद्द करें', 'ਰੱਦ ਕਰੋ'], Close: ['बंद करें', 'ਬੰਦ ਕਰੋ'], Done: ['हो गया', 'ਹੋ ਗਿਆ'],
  Edit: ['संपादित करें', 'ਸੋਧੋ'], Delete: ['हटाएँ', 'ਮਿਟਾਓ'], Remove: ['हटाएँ', 'ਹਟਾਓ'], Back: ['वापस', 'ਵਾਪਸ'], Next: ['आगे', 'ਅੱਗੇ'],
  Export: ['निर्यात', 'ਐਕਸਪੋਰਟ'], Upload: ['अपलोड', 'ਅੱਪਲੋਡ'], Search: ['खोजें', 'ਖੋਜੋ'], Clear: ['साफ़ करें', 'ਸਾਫ਼ ਕਰੋ'], Yes: ['हाँ', 'ਹਾਂ'], No: ['नहीं', 'ਨਹੀਂ'],
  Approve: ['स्वीकृत करें', 'ਮਨਜ਼ੂਰ ਕਰੋ'], Reject: ['अस्वीकार करें', 'ਰੱਦ ਕਰੋ'], Accept: ['स्वीकार करें', 'ਸਵੀਕਾਰ ਕਰੋ'], 'Turn down': ['मना करें', 'ਨਾਂਹ ਕਰੋ'],
  Restore: ['वापस लाएँ', 'ਮੁੜ ਲਿਆਓ'], Change: ['बदलें', 'ਬਦਲੋ'], 'Sign out': ['साइन आउट', 'ਸਾਈਨ ਆਊਟ'], Today: ['आज', 'ਅੱਜ'], Yesterday: ['कल', 'ਕੱਲ੍ਹ'],
  'This week': ['इस सप्ताह', 'ਇਸ ਹਫ਼ਤੇ'], 'This month': ['इस महीने', 'ਇਸ ਮਹੀਨੇ'], 'Last month': ['पिछले महीने', 'ਪਿਛਲੇ ਮਹੀਨੇ'], 'Last 7 days': ['पिछले 7 दिन', 'ਪਿਛਲੇ 7 ਦਿਨ'],
  'Last 30 days': ['पिछले 30 दिन', 'ਪਿਛਲੇ 30 ਦਿਨ'], 'Last 3 months': ['पिछले 3 महीने', 'ਪਿਛਲੇ 3 ਮਹੀਨੇ'], 'This year': ['इस वर्ष', 'ਇਸ ਸਾਲ'], Custom: ['अपनी तारीख़ें', 'ਆਪਣੀਆਂ ਤਾਰੀਖਾਂ'],
  'View all': ['सभी देखें', 'ਸਾਰੇ ਵੇਖੋ'], 'Add expense': ['खर्च जोड़ें', 'ਖਰਚ ਜੋੜੋ'], 'Add enquiry': ['पूछताछ जोड़ें', 'ਪੁੱਛਗਿੱਛ ਜੋੜੋ'], 'Add chart': ['चार्ट जोड़ें', 'ਚਾਰਟ ਜੋੜੋ'],
  Budgets: ['बजट', 'ਬਜਟ'], 'Set budgets': ['बजट तय करें', 'ਬਜਟ ਤੈਅ ਕਰੋ'], Categories: ['श्रेणियाँ', 'ਸ਼੍ਰੇਣੀਆਂ'], 'Check file': ['फ़ाइल जाँचें', 'ਫ਼ਾਈਲ ਜਾਂਚੋ'],
  Profile: ['प्रोफ़ाइल', 'ਪ੍ਰੋਫਾਈਲ'], Security: ['सुरक्षा', 'ਸੁਰੱਖਿਆ'], Display: ['प्रदर्शन', 'ਦਿੱਖ'], Theme: ['थीम', 'ਥੀਮ'], Language: ['भाषा', 'ਭਾਸ਼ਾ'], Currency: ['मुद्रा', 'ਮੁਦਰਾ'],
  Light: ['हल्का', 'ਹਲਕਾ'], Dark: ['गहरा', 'ਗੂੜ੍ਹਾ'], 'Same as computer': ['कंप्यूटर जैसा', 'ਕੰਪਿਊਟਰ ਵਾਂਗ'],
  // table headings and labels
  Name: ['नाम', 'ਨਾਮ'], Phone: ['फ़ोन', 'ਫ਼ੋਨ'], Mobile: ['मोबाइल', 'ਮੋਬਾਈਲ'], 'E-mail': ['ई-मेल', 'ਈ-ਮੇਲ'], Course: ['कोर्स', 'ਕੋਰਸ'], Status: ['स्थिति', 'ਸਥਿਤੀ'],
  Branch: ['शाखा', 'ਸ਼ਾਖਾ'], Student: ['छात्र', 'ਵਿਦਿਆਰਥੀ'], Actions: ['कार्य', 'ਕਾਰਵਾਈਆਂ'], Amount: ['राशि', 'ਰਕਮ'], Date: ['तारीख़', 'ਤਾਰੀਖ'], Time: ['समय', 'ਸਮਾਂ'],
  When: ['कब', 'ਕਦੋਂ'], Who: ['कौन', 'ਕੌਣ'], Type: ['प्रकार', 'ਕਿਸਮ'], Mode: ['माध्यम', 'ਢੰਗ'], 'Mode of payment': ['भुगतान का माध्यम', 'ਭੁਗਤਾਨ ਦਾ ਢੰਗ'], Category: ['श्रेणी', 'ਸ਼੍ਰੇਣੀ'],
  Remark: ['टिप्पणी', 'ਟਿੱਪਣੀ'], Remarks: ['टिप्पणियाँ', 'ਟਿੱਪਣੀਆਂ'], Reason: ['कारण', 'ਕਾਰਨ'], Receipt: ['रसीद', 'ਰਸੀਦ'], Source: ['स्रोत', 'ਸਰੋਤ'], Total: ['कुल', 'ਕੁੱਲ'],
  Collected: ['वसूल', 'ਉਗਰਾਹਿਆ'], 'Fees collected': ['वसूली गई फीस', 'ਉਗਰਾਹੀ ਫੀਸ'], 'Net profit': ['शुद्ध लाभ', 'ਸ਼ੁੱਧ ਮੁਨਾਫ਼ਾ'], 'Pending dues': ['बकाया राशि', 'ਬਕਾਇਆ ਰਕਮ'],
  Registrations: ['पंजीकरण', 'ਰਜਿਸਟ੍ਰੇਸ਼ਨਾਂ'], Enquiries: ['पूछताछ', 'ਪੁੱਛਗਿੱਛਾਂ'], 'New enquiries': ['नई पूछताछ', 'ਨਵੀਆਂ ਪੁੱਛਗਿੱਛਾਂ'], 'Follow-ups due': ['बाकी फ़ॉलो-अप', 'ਬਾਕੀ ਫਾਲੋ-ਅੱਪ'],
  'Next follow-up': ['अगला फ़ॉलो-अप', 'ਅਗਲਾ ਫਾਲੋ-ਅੱਪ'], Attendance: ['उपस्थिति', 'ਹਾਜ਼ਰੀ'], Certificate: ['प्रमाणपत्र', 'ਸਰਟੀਫਿਕੇਟ'], Discontinued: ['बंद', 'ਬੰਦ'],
  'On hold': ['रुका हुआ', 'ਰੁਕਿਆ'], Active: ['सक्रिय', 'ਸਰਗਰਮ'], Completed: ['पूर्ण', 'ਪੂਰਾ'], Joined: ['जुड़ गए', 'ਜੁੜ ਗਏ'], Overdue: ['बकाया', 'ਬਕਾਇਆ'],
  'Assigned to': ['सौंपा गया', 'ਸੌਂਪਿਆ'], 'Received by': ['प्राप्तकर्ता', 'ਪ੍ਰਾਪਤਕਰਤਾ'], Location: ['स्थान', 'ਸਥਾਨ'], Message: ['संदेश', 'ਸੁਨੇਹਾ'], Details: ['विवरण', 'ਵੇਰਵੇ'],
  From: ['से', 'ਤੋਂ'], To: ['तक', 'ਤੱਕ'], 'Reg. no.': ['पंजीकरण सं.', 'ਰਜਿ. ਨੰ.'], 'Registration no.': ['पंजीकरण संख्या', 'ਰਜਿਸਟ੍ਰੇਸ਼ਨ ਨੰਬਰ'], Paid: ['भुगतान', 'ਭੁਗਤਾਨ'],
  Balance: ['शेष', 'ਬਾਕੀ'], Discount: ['छूट', 'ਛੋਟ'], 'Total fee': ['कुल फीस', 'ਕੁੱਲ ਫੀਸ'], Payments: ['भुगतान', 'ਭੁਗਤਾਨ'], Expense: ['खर्च', 'ਖਰਚ'],
  'Paid to': ['किसे दिया', 'ਕਿਸ ਨੂੰ ਦਿੱਤਾ'], Proof: ['प्रमाण', 'ਸਬੂਤ'], 'Added by': ['जोड़ने वाले', 'ਜੋੜਨ ਵਾਲਾ'], 'All branches': ['सभी शाखाएँ', 'ਸਾਰੀਆਂ ਸ਼ਾਖਾਵਾਂ'],
  'All categories': ['सभी श्रेणियाँ', 'ਸਾਰੀਆਂ ਸ਼੍ਰੇਣੀਆਂ'], 'All modes': ['सभी माध्यम', 'ਸਾਰੇ ਢੰਗ'], Notifications: ['सूचनाएँ', 'ਸੂਚਨਾਵਾਂ'], 'My account': ['मेरा खाता', 'ਮੇਰਾ ਖਾਤਾ'],
  'Help & support': ['सहायता', 'ਮਦਦ'], 'Raise a ticket': ['टिकट बनाएँ', 'ਟਿਕਟ ਬਣਾਓ'], Trainer: ['प्रशिक्षक', 'ਟ੍ਰੇਨਰ'], Batch: ['बैच', 'ਬੈਚ'], Batches: ['बैच', 'ਬੈਚ'],
  Staff: ['स्टाफ़', 'ਸਟਾਫ਼'], Roles: ['भूमिकाएँ', 'ਭੂਮਿਕਾਵਾਂ'], Website: ['वेबसाइट', 'ਵੈੱਬਸਾਈਟ'], Score: ['अंक', 'ਅੰਕ'], Conversion: ['रूपांतरण', 'ਤਬਦੀਲੀ'],
  'Active students': ['सक्रिय छात्र', 'ਸਰਗਰਮ ਵਿਦਿਆਰਥੀ'], 'Total registrations': ['कुल पंजीकरण', 'ਕੁੱਲ ਰਜਿਸਟ੍ਰੇਸ਼ਨਾਂ'], 'Monthly budgets': ['मासिक बजट', 'ਮਹੀਨਾਵਾਰ ਬਜਟ'],
  'Fee collection': ['फीस वसूली', 'ਫੀਸ ਉਗਰਾਹੀ'], 'Fee management': ['फीस प्रबंधन', 'ਫੀਸ ਪ੍ਰਬੰਧ'], 'Bulk upload': ['बल्क अपलोड', 'ਬਲਕ ਅੱਪਲੋਡ'], 'Students & certificates': ['छात्र और प्रमाणपत्र', 'ਵਿਦਿਆਰਥੀ ਤੇ ਸਰਟੀਫਿਕੇਟ'],
  'Batches & attendance': ['बैच और उपस्थिति', 'ਬੈਚ ਤੇ ਹਾਜ਼ਰੀ'], 'Nothing in this period.': ['इस अवधि में कुछ नहीं।', 'ਇਸ ਸਮੇਂ ਵਿੱਚ ਕੁਝ ਨਹੀਂ।'],
}

export type DictLang = 'hi' | 'pa'
/** The word in that language, or null when it is not one of the panel's words. */
export function translate(text: string, lang: DictLang): string | null {
  const hit = D[text]
  return hit ? hit[lang === 'hi' ? 0 : 1] : null
}
