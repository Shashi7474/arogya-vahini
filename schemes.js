// Government health schemes available to patients in Karnataka, with a simple eligibility matcher.
//
// IMPORTANT: this is guidance for staff and families, not an official eligibility decision. Benefit amounts
// and rules change; every entry points to the official source. Review this file whenever a scheme changes
// (see README -> "Keeping scheme information current"). Figures were last checked on REVIEWED.
const REVIEWED = '2026-11-13';

const CATEGORIES = [
  'Hospital insurance', 'Mother and child', 'Children and adolescents', 'Infectious disease',
  'Non-communicable disease', 'Mental health', 'Senior citizens', 'Medicines and care',
  'Digital health', 'Employer-linked', 'Emergency',
];

const SCHEMES = [
  /* ================= Central government ================= */
  {
    id: 'pmjay', level: 'Central', categories: ['Hospital insurance'],
    name: 'Ayushman Bharat PM-JAY',
    summary: 'Cashless hospital cover of up to ₹5 lakh per family per year for secondary and tertiary care at empanelled government and private hospitals. In Karnataka it runs through Arogya Karnataka.',
    benefits: ['Up to ₹5 lakh per family per year, cashless, at empanelled hospitals', 'Pre-existing conditions covered from the first day', 'Covers surgery, hospital stay, medicines and diagnostics listed in the benefit packages'],
    eligibility: ['Families identified from the Socio-Economic Caste Census 2011 deprivation and occupation criteria', 'Eligibility is checked by name, ration card or mobile number on the PM-JAY portal, not by income alone', 'Citizens aged 70 and above are covered separately under Ayushman Vay Vandana'],
    apply: ['Check eligibility at mera.pmjay.gov.in or call 14555', 'Complete e-KYC with Aadhaar at a Common Service Centre, an empanelled hospital’s Ayushman Mitra desk or in the Ayushman app', 'Download or collect the Ayushman card'],
    documents: ['Aadhaar (for e-KYC)', 'Ration card or other family proof', 'Mobile number'],
    website: 'https://pmjay.gov.in', helpline: '14555',
  },
  {
    id: 'vayvandana', level: 'Central', categories: ['Hospital insurance', 'Senior citizens'],
    name: 'Ayushman Vay Vandana (age 70 and above)',
    summary: 'Every citizen aged 70 or above can get up to ₹5 lakh a year of cashless hospital cover under PM-JAY, whatever their income.',
    benefits: ['Up to ₹5 lakh a year; shared among the family’s members aged 70+ if the family is not already in PM-JAY', 'Seniors in families already covered by PM-JAY get an extra top-up of up to ₹5 lakh just for themselves', 'A separate Vay Vandana card'],
    eligibility: ['Age 70 or above', 'No income limit', 'Members of CGHS, ECHS or the central armed police forces can choose between their own scheme and Vay Vandana'],
    apply: ['Register on the PM-JAY portal or the Ayushman app with Aadhaar e-KYC and mobile OTP', 'Or visit a Common Service Centre or an empanelled hospital'],
    documents: ['Aadhaar (mandatory for this card)', 'Mobile number'],
    website: 'https://pmjay.gov.in', helpline: '14555',
  },
  {
    id: 'abha', level: 'Central', categories: ['Digital health'],
    name: 'ABHA digital health ID (Ayushman Bharat Digital Mission)',
    summary: 'A free, voluntary 14-digit health ID that lets a person link prescriptions and reports and share them with doctors with their consent.',
    benefits: ['Free ABHA number and ABHA address', 'Link and share health records with consent', 'Accepted at hospitals and health apps connected to the Ayushman Bharat Digital Mission'],
    eligibility: ['Open to everyone; creation is voluntary'],
    apply: ['Create it at abha.abdm.gov.in with Aadhaar or a mobile number', 'Or ask at a health centre or Ayushman Arogya Mandir'],
    documents: ['Aadhaar or a mobile number'],
    website: 'https://abdm.gov.in', helpline: '',
  },
  {
    id: 'aam', level: 'Central', categories: ['Medicines and care', 'Non-communicable disease'],
    name: 'Ayushman Arogya Mandir (health and wellness centre)',
    summary: 'Primary health care close to home: free consultation, essential medicines and basic tests, with screening for common diseases.',
    benefits: ['Free consultation, essential medicines and basic diagnostic tests', 'Screening for diabetes, high blood pressure and common cancers', 'Maternal and child health, immunisation, wellness sessions and referral to higher hospitals'],
    eligibility: ['Open to everyone'],
    apply: ['Walk in to the nearest Ayushman Arogya Mandir, sub-centre or PHC, or ask the local ASHA worker'],
    documents: ['None required for consultation'],
    website: 'https://nhm.gov.in', helpline: '',
  },
  {
    id: 'jsy', level: 'Central', categories: ['Mother and child'],
    name: 'Janani Suraksha Yojana (JSY)',
    summary: 'Cash assistance for pregnant women who deliver in a government or accredited health facility.',
    benefits: ['One-time cash incentive after an institutional delivery (the amount depends on the state and on rural or urban category)', 'ASHA worker support to reach the facility'],
    eligibility: ['Pregnant women delivering in a government or accredited private facility', 'Category conditions such as age, BPL or SC/ST status and number of births vary by state'],
    apply: ['Register the pregnancy with the ASHA worker, Anganwadi or PHC and get the Mother and Child Protection card', 'Deliver at an eligible facility; payment is made to the bank account'],
    documents: ['Mother and Child Protection card', 'Bank account details', 'Aadhaar if required by the state'],
    website: 'https://nhm.gov.in', helpline: '',
  },
  {
    id: 'jssk', level: 'Central', categories: ['Mother and child'],
    name: 'Janani Shishu Suraksha Karyakram (JSSK)',
    summary: 'Free delivery care for mothers and free treatment for sick newborns and infants in government facilities.',
    benefits: ['Free normal delivery and caesarean section', 'Free medicines, consumables, tests, blood and diet during the stay', 'Free transport from home to the facility, between facilities and back home', 'The same entitlements for sick newborns and infants up to one year'],
    eligibility: ['All pregnant women delivering in government health institutions', 'Sick newborns and infants up to one year'],
    apply: ['Go to the nearest government facility or call 108 for transport'],
    documents: ['Mother and Child Protection card helps but should not delay care'],
    website: 'https://nhm.gov.in', helpline: '108',
  },
  {
    id: 'pmsma', level: 'Central', categories: ['Mother and child'],
    name: 'Pradhan Mantri Surakshit Matritva Abhiyan (PMSMA)',
    summary: 'A free, specialist antenatal check-up on the 9th of every month at government facilities.',
    benefits: ['Free check-up by an obstetrician or doctor on the 9th of every month', 'Tests, advice and identification of high-risk pregnancies'],
    eligibility: ['Pregnant women, particularly in the second and third trimester'],
    apply: ['Attend the nearest government facility on the 9th, or ask the ASHA worker'],
    documents: ['Mother and Child Protection card'],
    website: 'https://nhm.gov.in', helpline: '',
  },
  {
    id: 'pmmvy', level: 'Central', categories: ['Mother and child'],
    name: 'Pradhan Mantri Matru Vandana Yojana (PMMVY)',
    summary: 'A cash maternity benefit paid to the bank account of eligible pregnant and breastfeeding women.',
    benefits: ['₹5,000 for the first living child, paid in instalments', '₹6,000 for a second child if she is a girl, paid after the birth'],
    eligibility: ['Pregnant and breastfeeding women aged 19 or above', 'First living child; second child only if a girl', 'Not for women who already receive paid maternity benefit as government employees or under any law'],
    apply: ['Register at the Anganwadi centre or an approved health facility, or on the PMMVY portal', 'Instalments are linked to pregnancy registration, a check-up, and birth registration with first vaccinations'],
    documents: ['Mother and Child Protection card', 'Aadhaar', 'Bank or post office account'],
    website: 'https://pmmvy.wcd.gov.in', helpline: '',
  },
  {
    id: 'poshan', level: 'Central', categories: ['Mother and child', 'Children and adolescents'],
    name: 'Poshan 2.0 and Anganwadi services',
    summary: 'Supplementary nutrition, growth monitoring and early-learning at Anganwadi centres for young children and for pregnant and breastfeeding women.',
    benefits: ['Take-home ration or hot cooked meals', 'Growth monitoring and nutrition counselling', 'Help with immunisation and referral; pre-school education for ages 3 to 6'],
    eligibility: ['Children up to 6 years', 'Pregnant women and breastfeeding mothers'],
    apply: ['Register at the nearest Anganwadi centre'],
    documents: ['None required to start; the Anganwadi worker records details'],
    website: '', helpline: '',
  },
  {
    id: 'rbsk', level: 'Central', categories: ['Children and adolescents'],
    name: 'Rashtriya Bal Swasthya Karyakram (RBSK)',
    summary: 'Free health screening of children from birth to 18 years for birth defects, deficiencies, diseases and developmental delays, with free treatment.',
    benefits: ['Screening at Anganwadi centres and schools by mobile health teams', 'Free treatment, including surgery, through district early intervention centres'],
    eligibility: ['Children aged 0 to 18 years'],
    apply: ['Mobile health teams visit; families can also ask the ASHA worker or PHC'],
    documents: ['None'],
    website: 'https://nhm.gov.in', helpline: '',
  },
  {
    id: 'uip', level: 'Central', categories: ['Children and adolescents', 'Mother and child'],
    name: 'Universal Immunisation Programme (UIP)',
    summary: 'Free vaccines for children and pregnant women against 12 vaccine-preventable diseases, with digital records on U-WIN.',
    benefits: ['Free vaccines at government facilities and village outreach sessions', 'Tetanus-diphtheria vaccination for pregnant women and at ages 10 and 16', 'Digital vaccination record on U-WIN'],
    eligibility: ['Newborns and children following the national schedule', 'Pregnant women'],
    apply: ['Attend the village immunisation day or the nearest health centre; the ASHA worker keeps the schedule'],
    documents: ['Mother and Child Protection card or vaccination card'],
    website: 'https://mohfw.gov.in', helpline: '',
  },
  {
    id: 'rksk', level: 'Central', categories: ['Children and adolescents'],
    name: 'Rashtriya Kishor Swasthya Karyakram (RKSK)',
    summary: 'Adolescent health programme with friendly clinics, counselling and weekly iron-folic acid tablets.',
    benefits: ['Counselling on nutrition, mental and reproductive health', 'Weekly iron and folic acid supplementation', 'Adolescent-friendly health clinics'],
    eligibility: ['Adolescents aged 10 to 19 years'],
    apply: ['Visit an adolescent-friendly health clinic or ask at school or the PHC'],
    documents: ['None'],
    website: 'https://nhm.gov.in', helpline: '',
  },
  {
    id: 'anemia', level: 'Central', categories: ['Children and adolescents', 'Mother and child'],
    name: 'Anaemia Mukt Bharat',
    summary: 'Free iron and folic acid supplements, testing and deworming to prevent and treat anaemia.',
    benefits: ['Free iron-folic acid tablets or syrup', 'Haemoglobin testing and deworming', 'Nutrition advice'],
    eligibility: ['Children, adolescents, women of reproductive age, pregnant and breastfeeding women'],
    apply: ['Ask at the Anganwadi, school, sub-centre or PHC'],
    documents: ['None'],
    website: 'https://nhm.gov.in', helpline: '',
  },
  {
    id: 'ntep', level: 'Central', categories: ['Infectious disease'],
    name: 'National TB Elimination Programme and Ni-kshay Poshan Yojana',
    summary: 'Free tuberculosis (TB) tests and treatment, plus ₹1,000 a month nutrition support while on treatment.',
    benefits: ['Free tests and the full course of TB medicines at government facilities', 'Ni-kshay Poshan Yojana: ₹1,000 a month by bank transfer for the whole treatment (from 1 November 2024)', 'Ni-kshay Mitra volunteers can offer extra nutrition and social support'],
    eligibility: ['Every person diagnosed with TB and notified on the Ni-kshay portal'],
    apply: ['Get tested at any government facility; give bank account details to the health worker for the transfer'],
    documents: ['Bank account (ideally Aadhaar-linked)', 'Identity proof'],
    website: 'https://tbcindia.gov.in', helpline: '1800-11-6666',
  },
  {
    id: 'nvbdcp', level: 'Central', categories: ['Infectious disease'],
    name: 'National Vector Borne Disease Control Programme',
    summary: 'Free testing and treatment for malaria and related mosquito-borne diseases at government facilities, with prevention measures.',
    benefits: ['Free malaria tests and treatment', 'Dengue testing at designated government hospitals', 'Mosquito control and bed nets in affected areas'],
    eligibility: ['Open to everyone at government facilities'],
    apply: ['Visit the PHC or district hospital; report fever outbreaks to the health worker'],
    documents: ['None'],
    website: 'https://nhm.gov.in', helpline: '',
  },
  {
    id: 'naco', level: 'Central', categories: ['Infectious disease'],
    name: 'National AIDS and STD Control Programme',
    summary: 'Free, confidential HIV testing and counselling and free antiretroviral treatment.',
    benefits: ['Free confidential testing and counselling', 'Free lifelong antiretroviral therapy at ART centres', 'Services to prevent mother-to-child transmission'],
    eligibility: ['Open to everyone'],
    apply: ['Visit an integrated counselling and testing centre (ICTC) or ART centre at a government hospital'],
    documents: ['None required'],
    website: 'https://naco.gov.in', helpline: '1097',
  },
  {
    id: 'hepatitis', level: 'Central', categories: ['Infectious disease'],
    name: 'National Viral Hepatitis Control Programme',
    summary: 'Free testing, vaccination and treatment for hepatitis B and C at designated government sites.',
    benefits: ['Free diagnosis and treatment', 'Hepatitis B vaccination for health workers and high-risk groups'],
    eligibility: ['Open to everyone at designated treatment sites'],
    apply: ['Ask at the district hospital or the nearest designated treatment site'],
    documents: ['None'],
    website: 'https://nhm.gov.in', helpline: '',
  },
  {
    id: 'npncd', level: 'Central', categories: ['Non-communicable disease'],
    name: 'National Programme for Prevention and Control of NCDs',
    summary: 'Population-based screening for diabetes, high blood pressure and common cancers, with free treatment at government facilities.',
    benefits: ['Free screening for diabetes, hypertension, and oral, breast and cervical cancer from age 30', 'Free medicines for blood pressure and diabetes at Ayushman Arogya Mandirs', 'Referral to district hospitals for further care'],
    eligibility: ['Everyone aged 30 and above; earlier for people with symptoms or known disease'],
    apply: ['Visit the nearest Ayushman Arogya Mandir or PHC'],
    documents: ['None'],
    website: 'https://nhm.gov.in', helpline: '',
  },
  {
    id: 'pmndp', level: 'Central', categories: ['Non-communicable disease'],
    name: 'Pradhan Mantri National Dialysis Programme',
    summary: 'Dialysis services at district hospitals, free for patients below the poverty line.',
    benefits: ['Free haemodialysis for BPL patients at district hospitals', 'Dialysis is also part of the benefit packages under PM-JAY'],
    eligibility: ['Patients with kidney failure needing dialysis; free for BPL households (arrangements for others vary by state)'],
    apply: ['Ask the nephrologist or physician at the district hospital dialysis unit to register you'],
    documents: ['BPL or priority ration card', 'Medical prescription or referral'],
    website: 'https://nhm.gov.in', helpline: '',
  },
  {
    id: 'npcbvi', level: 'Central', categories: ['Non-communicable disease', 'Senior citizens'],
    name: 'National Programme for Control of Blindness and Visual Impairment',
    summary: 'Free eye screening and cataract surgery at government facilities and partner centres.',
    benefits: ['Free eye check-up and cataract surgery', 'Free spectacles for school children'],
    eligibility: ['Open to everyone; older adults and low-income patients are prioritised in camps'],
    apply: ['Visit the district hospital eye department or an eye camp announced by the PHC'],
    documents: ['None'],
    website: 'https://nhm.gov.in', helpline: '',
  },
  {
    id: 'nphce', level: 'Central', categories: ['Senior citizens'],
    name: 'National Programme for Health Care of the Elderly',
    summary: 'Dedicated geriatric clinics and care for people aged 60 and above in government hospitals.',
    benefits: ['Separate geriatric OPD and wards at district hospitals', 'Rehabilitation and home-based care in some districts'],
    eligibility: ['Senior citizens aged 60 and above'],
    apply: ['Visit the geriatric clinic at the district hospital'],
    documents: ['Age proof'],
    website: 'https://nhm.gov.in', helpline: '',
  },
  {
    id: 'telemanas', level: 'Central', categories: ['Mental health'],
    name: 'Tele-MANAS (free mental health helpline)',
    summary: 'A free, confidential 24-hour tele-counselling service in many languages, run with NIMHANS in Bengaluru.',
    benefits: ['Free counselling for stress, anxiety, low mood, sleep problems and crisis support', 'Available 24 hours a day in more than 20 languages', 'Referral to local mental health services'],
    eligibility: ['Open to everyone'],
    apply: ['Call 14416 or 1800-891-4416 and choose your language'],
    documents: ['None'],
    website: '', helpline: '14416',
  },
  {
    id: 'esanjeevani', level: 'Central', categories: ['Digital health', 'Medicines and care'],
    name: 'e-Sanjeevani telemedicine',
    summary: 'Free video or audio consultations with government doctors, from home or through the local health centre.',
    benefits: ['Free doctor consultation and e-prescription', 'Specialist advice for patients at Ayushman Arogya Mandirs'],
    eligibility: ['Open to everyone'],
    apply: ['Use the e-Sanjeevani app or website, or ask at the nearest health centre'],
    documents: ['Mobile number'],
    website: 'https://esanjeevani.mohfw.gov.in', helpline: '',
  },
  {
    id: 'janaushadhi', level: 'Central', categories: ['Medicines and care'],
    name: 'Pradhan Mantri Bhartiya Janaushadhi Pariyojana',
    summary: 'Quality generic medicines at Jan Aushadhi Kendras at prices far below branded medicines.',
    benefits: ['Generic medicines typically 50 to 80 percent cheaper than branded ones', 'A wide product list of medicines and surgical items'],
    eligibility: ['Open to everyone'],
    apply: ['Visit a Jan Aushadhi Kendra; find one on the Jan Aushadhi website or app'],
    documents: ['Doctor’s prescription'],
    website: 'https://janaushadhi.gov.in', helpline: '',
  },
  {
    id: 'ran', level: 'Central', categories: ['Hospital insurance', 'Non-communicable disease'],
    name: 'Rashtriya Arogya Nidhi and Health Minister’s Cancer Patient Fund',
    summary: 'One-time financial help for patients below the poverty line with major life-threatening illnesses, treated at government hospitals.',
    benefits: ['Financial assistance towards treatment of serious illnesses such as cancer, heart and kidney disease', 'Paid to the treating government hospital'],
    eligibility: ['Patients below the poverty line', 'Treatment at a government hospital or institute covered by the fund; limits and conditions are set by the Health Ministry'],
    apply: ['The treating government hospital’s medical superintendent submits the application with the estimate'],
    documents: ['BPL or income certificate', 'Medical estimate from the government hospital', 'Identity proof'],
    website: 'https://mohfw.gov.in', helpline: '',
  },
  {
    id: 'esic', level: 'Central', categories: ['Employer-linked', 'Hospital insurance'],
    name: 'ESIC medical benefit',
    summary: 'Full medical care for insured employees in factories and establishments, and for their families, through ESIC dispensaries and hospitals.',
    benefits: ['Medical care for the worker and family at ESIC facilities and tie-up hospitals', 'Sickness, maternity and disablement cash benefits'],
    eligibility: ['Employees of covered establishments earning up to the wage ceiling (₹21,000 a month at the last review)', 'Contributions are shared by employer and employee'],
    apply: ['Through the employer, who registers the employee and issues an insurance number'],
    documents: ['ESIC insurance number or e-Pehchan card'],
    website: 'https://www.esic.gov.in', helpline: '',
  },
  {
    id: 'cghs', level: 'Central', categories: ['Employer-linked'],
    name: 'Central Government Health Scheme (CGHS)',
    summary: 'Medical care for central government employees, pensioners and their dependants.',
    benefits: ['Consultation, medicines and tests at CGHS wellness centres', 'Cashless treatment at empanelled hospitals'],
    eligibility: ['Serving and retired central government employees and eligible dependants in CGHS areas'],
    apply: ['Apply for a CGHS card through the employer or pension office'],
    documents: ['Service or pension proof', 'Dependant details'],
    website: 'https://cghs.mohfw.gov.in', helpline: '',
  },
  {
    id: 'echs', level: 'Central', categories: ['Employer-linked'],
    name: 'Ex-Servicemen Contributory Health Scheme (ECHS)',
    summary: 'Cashless medical care for retired armed forces personnel and their dependants through polyclinics and empanelled hospitals.',
    benefits: ['Care at ECHS polyclinics', 'Cashless treatment at empanelled hospitals'],
    eligibility: ['Ex-servicemen pensioners and eligible dependants'],
    apply: ['Apply through the nearest ECHS polyclinic'],
    documents: ['Discharge book or pension payment order', 'Dependant details'],
    website: 'https://www.echs.gov.in', helpline: '',
  },

  /* ================= Karnataka ================= */
  {
    id: 'abark', level: 'Karnataka', categories: ['Hospital insurance'],
    name: 'Ayushman Bharat – Arogya Karnataka (AB-ArK)',
    summary: 'Karnataka’s health assurance scheme, run by the Suvarna Arogya Suraksha Trust. It combines PM-JAY with the state scheme.',
    benefits: ['Up to ₹5 lakh per family per year, cashless, for eligible (BPL / NFSA) families at empanelled hospitals', 'General (APL) patients can use it for referred care, with part of the cost covered at reduced package rates; confirm the current terms at the hospital', 'Cards and IDs are issued per family member'],
    eligibility: ['Residents of Karnataka', 'BPL and other eligible families receive full cashless cover; other residents receive partial cover', 'Valid only at empanelled hospitals within Karnataka'],
    apply: ['Go to a government hospital or Arogya Mitra desk with your ration card and Aadhaar for enrolment', 'Call 104 or 1800-425-8330 for help'],
    documents: ['Ration card', 'Aadhaar', 'Mobile number'],
    website: 'https://arogya.karnataka.gov.in', helpline: '104 / 1800-425-8330',
  },
  {
    id: 'yeshasvini', level: 'Karnataka', categories: ['Hospital insurance', 'Employer-linked'],
    name: 'Yeshasvini Co-operative Farmers Health Care Scheme',
    summary: 'A voluntary health scheme for members of co-operative societies in Karnataka, including farmers, covering listed surgeries and treatments at network hospitals.',
    benefits: ['Cashless treatment for listed surgical procedures at network hospitals', 'Family coverage for a yearly premium set by the government for each enrolment period'],
    eligibility: ['Members of co-operative societies in Karnataka for the minimum membership period', 'Enrolment is open only during the annual window'],
    apply: ['Enrol through your co-operative society during the enrolment period'],
    documents: ['Co-operative society membership proof', 'Age and address proof'],
    website: '', helpline: '',
  },
  {
    id: 'jyothi', level: 'Karnataka', categories: ['Employer-linked'],
    name: 'Jyothi Sanjeevini',
    summary: 'Cashless treatment for listed serious ailments for Karnataka government employees and their dependants at empanelled hospitals.',
    benefits: ['Cashless care for the ailments listed in the scheme at empanelled hospitals'],
    eligibility: ['Karnataka state government employees and their dependants; confirm current coverage with your department'],
    apply: ['Through the employer’s drawing and disbursing officer'],
    documents: ['Employee identity and service details'],
    website: '', helpline: '',
  },
  {
    id: 'gruha', level: 'Karnataka', categories: ['Non-communicable disease'],
    name: 'Gruha Arogya (healthcare at your doorstep)',
    summary: 'Health teams visit homes to screen people aged 30 and above for common non-communicable diseases and provide medicines.',
    benefits: ['Free door-to-door screening for 14 conditions including diabetes, high blood pressure, oral, breast and cervical cancer', 'Free protocol medicines for diagnosed patients at the nearest Ayushman Arogya Mandir', 'Referral to taluk and district hospitals when needed'],
    eligibility: ['People aged 30 and above in Karnataka (rural areas first, with urban expansion under way)'],
    apply: ['Teams of ASHA workers and community health officers visit homes; you can also go to the nearest Ayushman Arogya Mandir'],
    documents: ['None required; an ABHA ID is used to track care'],
    website: '', helpline: '',
  },
  {
    id: 'mathrupoorna', level: 'Karnataka', categories: ['Mother and child'],
    name: 'Mathru Poorna',
    summary: 'A nutritious cooked meal at Anganwadi centres for pregnant and breastfeeding women.',
    benefits: ['A hot cooked meal on working days at the Anganwadi centre'],
    eligibility: ['Pregnant and breastfeeding women in Karnataka registered at an Anganwadi centre'],
    apply: ['Register at the nearest Anganwadi centre'],
    documents: ['Mother and Child Protection card'],
    website: '', helpline: '',
  },
  {
    id: 'santwana', level: 'Karnataka', categories: ['Emergency'],
    name: 'Mukhyamantri Santwana Harish Yojane',
    summary: 'Emergency treatment for road accident victims in the critical first hours, with the government meeting the cost.',
    benefits: ['Treatment first, payment later, for road accident victims at government and notified private hospitals', 'The government bears the emergency treatment cost up to the limit set in the current order'],
    eligibility: ['Road accident victims in Karnataka; the scheme does not depend on income'],
    apply: ['Call 108 or take the patient to the nearest hospital; the hospital handles the claim'],
    documents: ['None needed before treatment starts'],
    website: '', helpline: '108',
  },
];


// Extra words people search for, so "tuberculosis" finds the TB scheme and "pregnancy" finds maternity support.
const KEYWORDS = {
  pmjay: 'insurance health cover cashless hospital card ayushman bharat poor family surgery',
  vayvandana: 'elderly old age senior citizen 70 insurance hospital card',
  abha: 'health id digital records abdm card number',
  aam: 'primary care clinic health centre wellness phc sub-centre free medicines screening',
  jsy: 'pregnancy pregnant delivery childbirth maternity cash incentive institutional birth',
  jssk: 'pregnancy pregnant delivery childbirth caesarean newborn infant baby free ambulance transport diet',
  pmsma: 'pregnancy pregnant antenatal checkup check-up anc 9th',
  pmmvy: 'pregnancy pregnant maternity cash benefit money first child mother lactating breastfeeding',
  poshan: 'nutrition anganwadi malnutrition child pregnant lactating mother ration food',
  rbsk: 'child children school screening birth defects disability development delay',
  uip: 'vaccine vaccination immunisation immunization polio measles baby child injection u-win',
  rksk: 'teenager adolescent youth counselling iron',
  anemia: 'anaemia anemia iron folic haemoglobin hemoglobin tablets blood',
  ntep: 'tuberculosis tb cough nutrition nikshay ni-kshay treatment',
  nvbdcp: 'malaria dengue chikungunya mosquito fever vector',
  naco: 'hiv aids art antiretroviral sexually transmitted infection testing counselling',
  hepatitis: 'hepatitis jaundice liver b c vaccine',
  npncd: 'diabetes sugar hypertension blood pressure bp cancer screening ncd non-communicable',
  pmndp: 'dialysis kidney renal failure nephrology',
  npcbvi: 'eye cataract blindness vision spectacles glasses',
  nphce: 'elderly old age senior citizen geriatric',
  telemanas: 'mental health depression anxiety stress suicide counselling helpline sleep nimhans',
  esanjeevani: 'telemedicine online doctor video consultation prescription',
  janaushadhi: 'cheap medicine generic medicines pharmacy low cost drugs',
  ran: 'financial help cancer heart kidney transplant poor bpl serious illness fund',
  esic: 'worker employee factory insurance sickness maternity benefit',
  cghs: 'central government employee pensioner health scheme',
  echs: 'ex-servicemen army military veteran pensioner polyclinic',
  abark: 'karnataka insurance hospital cashless suvarna arogya suraksha trust sast card bpl apl',
  yeshasvini: 'farmer cooperative co-operative society surgery karnataka rural',
  jyothi: 'karnataka government employee cashless ailments',
  gruha: 'karnataka doorstep home visit screening diabetes blood pressure medicines asha',
  mathrupoorna: 'karnataka pregnancy pregnant lactating meal anganwadi mother food nutrition',
  santwana: 'karnataka accident road emergency trauma golden hour',
};
for (const s of SCHEMES) s.keywords = KEYWORDS[s.id] || '';

const HELPLINES = [
  { number: '112', name: 'Emergency response', note: 'Police, fire and medical emergencies, nationwide' },
  { number: '108', name: 'Free ambulance', note: 'Emergency ambulance service (Arogya Kavacha in Karnataka)' },
  { number: '104', name: 'Karnataka health helpline', note: 'Medical advice, health information and complaints' },
  { number: '14555', name: 'Ayushman Bharat PM-JAY', note: 'Eligibility, cards and hospital complaints' },
  { number: '1800-425-8330', name: 'Arogya Karnataka', note: 'Suvarna Arogya Suraksha Trust helpline' },
  { number: '14416', name: 'Tele-MANAS', note: 'Free 24-hour mental health support; also 1800-891-4416' },
  { number: '1800-11-6666', name: 'TB helpline', note: 'TB treatment and Ni-kshay support' },
  { number: '1097', name: 'National AIDS helpline', note: 'Free, confidential information and counselling' },
  { number: '1098', name: 'CHILDLINE', note: 'Help for children in need of care or protection' },
  { number: '181', name: 'Women helpline', note: 'Support for women in distress' },
];

/* ---------------- eligibility matching ---------------- */
const HOUSEHOLD = ['', 'bpl', 'apl'];
const EMPLOYMENT = ['', 'none', 'govt-central', 'govt-karnataka', 'ex-serviceman', 'esic', 'coop-member'];

function normalizeProfile(raw = {}) {
  const num = Number(raw.age);
  const age = raw.age === '' || raw.age == null || !Number.isFinite(num) || num < 0 || num > 120 ? null : Math.floor(num);
  const list = Array.isArray(raw.conditions) ? raw.conditions : String(raw.conditions || '').split(/[,;\n]/);
  return {
    age,
    gender: ['Male', 'Female', 'Other'].includes(raw.gender) ? raw.gender : '',
    state: String(raw.state || '').trim().slice(0, 60),
    pregnant: raw.pregnant === true || raw.pregnant === 'true' || raw.pregnant === 'on',
    lactating: raw.lactating === true || raw.lactating === 'true' || raw.lactating === 'on',
    household: HOUSEHOLD.includes(raw.household) ? raw.household : '',
    employment: EMPLOYMENT.includes(raw.employment) ? raw.employment : '',
    disability: raw.disability === true || raw.disability === 'true' || raw.disability === 'on',
    conditions: list.map((c) => String(c).toLowerCase().trim()).filter(Boolean).slice(0, 40),
  };
}

const L = (level, reason) => ({ level, reason });

// Each rule returns null (does not apply), or { level, reason } where level is
//   likely - the stated details meet the main criteria
//   check  - may qualify; needs verification with the official source or facility
//   open   - available to everyone, no eligibility test
const RULES = {
  pmjay: (p, h) => (p.household === 'bpl' ? L('likely', 'Household reported as below the poverty line or priority. Confirm the family appears in the PM-JAY database (call 14555).')
    : p.household === 'apl' ? L('check', 'Families outside the priority lists are usually not covered, but listings differ. Check by name or ration card at mera.pmjay.gov.in.')
      : L('check', 'Cover depends on the family being listed in the PM-JAY database, not on income alone. Check by name or ration card (call 14555).')),
  vayvandana: (p) => (p.age != null && p.age >= 70 ? L('likely', `Aged ${p.age}. Everyone 70 or above qualifies, whatever their income.`) : null),
  abha: () => L('open', 'Free and voluntary for everyone.'),
  aam: () => L('open', 'Free primary care for everyone at the nearest health centre.'),
  jsy: (p) => (p.pregnant ? L('likely', 'Pregnant. Cash incentive follows delivery at a government or accredited facility.') : null),
  jssk: (p) => (p.pregnant ? L('likely', 'Pregnant. Free delivery care, tests, diet and transport at government facilities.')
    : p.age != null && p.age <= 1 ? L('likely', 'Infants up to one year get free treatment when sick.') : null),
  pmsma: (p) => (p.pregnant ? L('likely', 'Pregnant. Free specialist check-up on the 9th of every month.') : null),
  pmmvy: (p) => {
    if (!(p.pregnant || p.lactating)) return null;
    if (p.employment === 'govt-central' || p.employment === 'govt-karnataka') return L('check', 'Women in regular government service, or entitled to paid maternity leave, are usually excluded.');
    if (p.age != null && p.age < 19) return L('check', 'The scheme lists women aged 19 or above. Ask the Anganwadi worker.');
    return L('check', 'Pregnant or breastfeeding. Applies to the first living child, or a second child if she is a girl.');
  },
  poshan: (p) => ((p.age != null && p.age <= 6) || p.pregnant || p.lactating ? L('likely', p.age != null && p.age <= 6 ? 'Children up to 6 years can register at the Anganwadi.' : 'Pregnant and breastfeeding women can register at the Anganwadi.') : null),
  rbsk: (p) => (p.age != null && p.age <= 18 ? L('likely', 'Children from birth to 18 years are covered by free screening and treatment.') : null),
  uip: (p) => (p.pregnant ? L('likely', 'Pregnant women receive free tetanus-diphtheria vaccination.')
    : p.age != null && p.age <= 5 ? L('likely', 'Free routine childhood vaccines.')
      : p.age != null && p.age <= 16 ? L('check', 'Tetanus-diphtheria boosters are given at 10 and 16 years. Ask the health centre.') : null),
  rksk: (p) => (p.age != null && p.age >= 10 && p.age <= 19 ? L('likely', 'Adolescents aged 10 to 19 can use the friendly clinics and weekly iron-folic acid.') : null),
  anemia: (p, h) => (h('anaemia', 'anemia') ? L('likely', 'Anaemia recorded. Free iron-folic acid and testing are available.')
    : (p.age != null && p.age <= 19) || p.pregnant || p.lactating || (p.gender === 'Female' && p.age != null && p.age <= 49) ? L('likely', 'Free iron-folic acid supplements for this age group and for women of reproductive age.') : null),
  ntep: (p, h) => (h('tubercul', 'tb') ? L('likely', 'TB recorded. Free treatment and ₹1,000 a month nutrition support once notified on Ni-kshay.') : null),
  nvbdcp: (p, h) => (h('malaria', 'dengue') ? L('likely', 'Free testing and treatment at government facilities.') : null),
  naco: (p, h) => (h('hiv') ? L('likely', 'Free confidential care and antiretroviral treatment at ART centres.') : null),
  hepatitis: (p, h) => (h('hepatitis') ? L('likely', 'Free testing and treatment at designated sites.') : null),
  npncd: (p, h) => (p.age != null && p.age >= 30 ? L('likely', 'Free screening for diabetes, blood pressure and common cancers from age 30.')
    : h('diabet', 'hypertens', 'cancer') ? L('likely', 'Recorded condition is managed under the NCD programme.') : null),
  pmndp: (p, h) => (h('kidney', 'dialysis') ? (p.household === 'bpl' ? L('likely', 'Kidney disease and BPL household: free dialysis at district hospitals.') : L('check', 'Kidney disease recorded. Dialysis is free for BPL patients; ask the district hospital about other arrangements.')) : null),
  npcbvi: (p, h) => (h('cataract', 'eye', 'vision') ? L('likely', 'Eye condition recorded. Free eye care and cataract surgery are available.') : p.age != null && p.age >= 50 ? L('check', 'Older adults are prioritised for free cataract screening and surgery.') : null),
  nphce: (p) => (p.age != null && p.age >= 60 ? L('likely', 'Aged 60 or above: geriatric clinics at district hospitals.') : null),
  telemanas: (p, h) => (h('mental', 'depress', 'anxiety', 'stress') ? L('likely', 'Free, confidential counselling any time on 14416.') : L('open', 'Free, confidential counselling for anyone, any time on 14416.')),
  esanjeevani: () => L('open', 'Free doctor consultations by phone or video.'),
  janaushadhi: () => L('open', 'Anyone with a prescription can buy low-cost generic medicines.'),
  ran: (p, h) => (p.household === 'bpl' && h('cancer', 'heart', 'kidney', 'transplant') ? L('check', 'BPL patient with a major illness. The treating government hospital can apply for help from the fund.') : null),
  esic: (p) => (p.employment === 'esic' ? L('likely', 'Reported as an ESIC-insured worker. Medical care for the worker and family at ESIC facilities.') : null),
  cghs: (p) => (p.employment === 'govt-central' ? L('likely', 'Central government employee or pensioner.') : null),
  echs: (p) => (p.employment === 'ex-serviceman' ? L('likely', 'Ex-serviceman. Cashless care through ECHS.') : null),
  abark: (p, h, ka) => (!ka ? null : p.household === 'bpl' ? L('likely', 'BPL household in Karnataka: cashless cover up to ₹5 lakh a year at empanelled hospitals.')
    : p.household === 'apl' ? L('check', 'General (APL) patients get partial cover for referred care. Confirm the current terms at the hospital.')
      : L('check', 'Karnataka residents are covered fully or partly depending on the ration card category. Ask the hospital’s Arogya Mitra.')),
  yeshasvini: (p, h, ka) => (ka && p.employment === 'coop-member' ? L('likely', 'Co-operative society member. Enrol during the yearly enrolment window.') : null),
  jyothi: (p, h, ka) => (ka && p.employment === 'govt-karnataka' ? L('likely', 'Karnataka government employee. Confirm coverage with the department.') : null),
  gruha: (p, h, ka) => (ka && p.age != null && p.age >= 30 ? L('likely', 'Aged 30 or above in Karnataka: doorstep screening and medicines for common NCDs.') : null),
  mathrupoorna: (p, h, ka) => (ka && (p.pregnant || p.lactating) ? L('likely', 'Pregnant or breastfeeding: a cooked meal at the Anganwadi centre.') : null),
  santwana: (p, h, ka) => (ka ? L('open', 'Applies to any road accident victim in Karnataka.') : null),
};

const RANK = { likely: 0, check: 1, open: 2 };

function matchSchemes(rawProfile) {
  const p = normalizeProfile(rawProfile);
  const has = (...needles) => p.conditions.some((c) => needles.some((n) => (n === 'tb' ? /\btb\b/.test(c) : c.includes(n))));
  const ka = !p.state || /karnataka/i.test(p.state);
  const out = [];
  SCHEMES.forEach((s, order) => {
    const m = RULES[s.id] ? RULES[s.id](p, has, ka)
      // Schemes added by an administrator are matched on age only; the reason tells staff to check the rest.
      : s.custom && p.age != null && p.age !== '' && p.age >= s.minAge && p.age <= s.maxAge
        ? { level: 'check', reason: 'Age fits. Check the other eligibility rules.' } : null;
    if (m) out.push({ id: s.id, level: m.level, reason: m.reason, order });
  });
  out.sort((a, b) => RANK[a.level] - RANK[b.level] || a.order - b.order);
  return out.map(({ order, ...rest }) => rest);
}

const schemeById = (id) => SCHEMES.find((s) => s.id === id) || null;

module.exports = { REVIEWED, CATEGORIES, SCHEMES, HELPLINES, HOUSEHOLD, EMPLOYMENT, normalizeProfile, matchSchemes, schemeById };
