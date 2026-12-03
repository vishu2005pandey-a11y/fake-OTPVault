const crypto = require('crypto');

/**
 * Format: [iso, name, dial, region, priceINR, stock, prefixes, pattern]
 * '#' in pattern represents a random digit; prefixes fill the leading digits after dial code.
 */
const RAW_COUNTRIES = [
  ['IN', 'India', '+91', 'Asia', 59, 412, ['98', '97', '96', '99', '91', '88', '70', '81'], '##### #####'],
  ['US', 'United States', '+1', 'Americas', 89, 328, ['212', '310', '415', '646', '305', '512', '718', '206'], '(###) ###-####'],
  ['GB', 'United Kingdom', '+44', 'Europe', 99, 215, ['77', '78', '79', '74', '75'], '#### ######'],
  ['AE', 'United Arab Emirates', '+971', 'Middle East', 119, 146, ['50', '52', '54', '55', '56', '58'], '## ### ####'],
  ['CA', 'Canada', '+1', 'Americas', 85, 194, ['416', '647', '604', '514', '403', '905'], '(###) ###-####'],
  ['AU', 'Australia', '+61', 'Oceania', 115, 138, ['41', '42', '43', '45', '48'], '### ### ###'],
  ['DE', 'Germany', '+49', 'Europe', 109, 184, ['151', '152', '160', '170', '171', '176'], '### ########'],
  ['FR', 'France', '+33', 'Europe', 105, 162, ['61', '62', '65', '67', '76', '78'], '# ## ## ## ##'],
  ['SG', 'Singapore', '+65', 'Asia', 129, 98, ['81', '82', '83', '84', '90', '91', '96'], '#### ####'],
  ['ID', 'Indonesia', '+62', 'Asia', 49, 520, ['812', '813', '821', '852', '857', '878'], '###-####-####'],
  ['MY', 'Malaysia', '+60', 'Asia', 65, 240, ['11', '12', '13', '16', '17', '19'], '##-### ####'],
  ['PH', 'Philippines', '+63', 'Asia', 55, 310, ['917', '918', '927', '939', '995'], '### ### ####'],
  ['TH', 'Thailand', '+66', 'Asia', 69, 188, ['81', '82', '84', '89', '92', '95'], '## ### ####'],
  ['VN', 'Vietnam', '+84', 'Asia', 59, 264, ['90', '91', '93', '96', '97', '98', '38'], '## ### ####'],
  ['JP', 'Japan', '+81', 'Asia', 149, 86, ['70', '80', '90'], '##-####-####'],
  ['KR', 'South Korea', '+82', 'Asia', 139, 92, ['10'], '##-####-####'],
  ['BR', 'Brazil', '+55', 'Americas', 69, 275, ['119', '219', '319', '419', '519'], '## #####-####'],
  ['MX', 'Mexico', '+52', 'Americas', 75, 205, ['55', '33', '81', '66'], '## #### ####'],
  ['AR', 'Argentina', '+54', 'Americas', 79, 144, ['911', '934', '935'], '## ####-####'],
  ['CO', 'Colombia', '+57', 'Americas', 65, 172, ['300', '310', '311', '315', '320'], '### ### ####'],
  ['CL', 'Chile', '+56', 'Americas', 85, 110, ['9'], '# #### ####'],
  ['PE', 'Peru', '+51', 'Americas', 75, 128, ['9'], '### ### ###'],
  ['SA', 'Saudi Arabia', '+966', 'Middle East', 129, 118, ['50', '53', '54', '55', '56', '59'], '## ### ####'],
  ['QA', 'Qatar', '+974', 'Middle East', 135, 64, ['33', '55', '66', '77'], '#### ####'],
  ['KW', 'Kuwait', '+965', 'Middle East', 129, 72, ['50', '55', '60', '66', '99'], '#### ####'],
  ['OM', 'Oman', '+968', 'Middle East', 119, 68, ['91', '92', '95', '99'], '#### ####'],
  ['BH', 'Bahrain', '+973', 'Middle East', 125, 58, ['32', '33', '36', '39'], '#### ####'],
  ['IL', 'Israel', '+972', 'Middle East', 119, 89, ['50', '52', '53', '54', '58'], '##-###-####'],
  ['TR', 'Turkey', '+90', 'Middle East', 79, 230, ['530', '532', '535', '542', '555'], '### ### ## ##'],
  ['RU', 'Russia', '+7', 'Europe', 75, 290, ['903', '905', '916', '925', '926', '985'], '(###) ###-##-##'],
  ['UA', 'Ukraine', '+380', 'Europe', 69, 185, ['50', '63', '66', '67', '68', '93', '95', '97'], '## ### ## ##'],
  ['PL', 'Poland', '+48', 'Europe', 85, 174, ['50', '51', '60', '66', '69', '72', '79'], '### ### ###'],
  ['NL', 'Netherlands', '+31', 'Europe', 115, 134, ['6'], '# #### ####'],
  ['BE', 'Belgium', '+32', 'Europe', 109, 96, ['47', '48', '49'], '### ## ## ##'],
  ['ES', 'Spain', '+34', 'Europe', 95, 168, ['61', '62', '63', '65', '66', '67', '69'], '### ### ###'],
  ['IT', 'Italy', '+39', 'Europe', 99, 159, ['320', '331', '347', '348', '380', '392'], '### ### ####'],
  ['PT', 'Portugal', '+351', 'Europe', 95, 112, ['91', '92', '93', '96'], '### ### ###'],
  ['CH', 'Switzerland', '+41', 'Europe', 149, 76, ['76', '77', '78', '79'], '## ### ## ##'],
  ['AT', 'Austria', '+43', 'Europe', 115, 84, ['650', '660', '664', '676', '699'], '### #######'],
  ['SE', 'Sweden', '+46', 'Europe', 119, 91, ['70', '72', '73', '76'], '##-### ## ##'],
  ['NO', 'Norway', '+47', 'Europe', 129, 73, ['40', '41', '45', '48', '90', '91', '95'], '### ## ###'],
  ['DK', 'Denmark', '+45', 'Europe', 125, 78, ['20', '21', '22', '30', '40', '50', '60'], '## ## ## ##'],
  ['FI', 'Finland', '+358', 'Europe', 119, 69, ['40', '41', '44', '45', '50'], '## ### ####'],
  ['IE', 'Ireland', '+353', 'Europe', 109, 88, ['83', '85', '86', '87', '89'], '## ### ####'],
  ['CZ', 'Czechia', '+420', 'Europe', 89, 118, ['601', '602', '603', '720', '731', '777'], '### ### ###'],
  ['RO', 'Romania', '+40', 'Europe', 79, 142, ['72', '73', '74', '75', '76', '77'], '### ### ###'],
  ['HU', 'Hungary', '+36', 'Europe', 85, 102, ['20', '30', '70'], '## ### ####'],
  ['GR', 'Greece', '+30', 'Europe', 89, 94, ['693', '694', '697', '698'], '### ### ####'],
  ['BG', 'Bulgaria', '+359', 'Europe', 79, 88, ['87', '88', '89'], '## ### ####'],
  ['RS', 'Serbia', '+381', 'Europe', 75, 96, ['60', '61', '62', '63', '64', '65', '69'], '## ### ####'],
  ['HR', 'Croatia', '+385', 'Europe', 89, 77, ['91', '92', '95', '98', '99'], '## ### ####'],
  ['SK', 'Slovakia', '+421', 'Europe', 89, 74, ['90', '91', '94'], '### ### ###'],
  ['LT', 'Lithuania', '+370', 'Europe', 85, 81, ['60', '61', '62', '65', '68', '69'], '### #####'],
  ['LV', 'Latvia', '+371', 'Europe', 85, 79, ['20', '22', '26', '27', '29'], '## ### ###'],
  ['EE', 'Estonia', '+372', 'Europe', 89, 76, ['51', '52', '53', '55', '56', '58'], '#### ####'],
  ['PK', 'Pakistan', '+92', 'Asia', 49, 340, ['300', '301', '312', '321', '333', '345'], '### #######'],
  ['BD', 'Bangladesh', '+880', 'Asia', 49, 295, ['17', '18', '19', '16', '15'], '####-######'],
  ['LK', 'Sri Lanka', '+94', 'Asia', 59, 134, ['71', '72', '75', '76', '77', '78'], '## ### ####'],
  ['NP', 'Nepal', '+977', 'Asia', 59, 128, ['980', '981', '984', '985', '986'], '###-#######'],
  ['ZA', 'South Africa', '+27', 'Africa', 69, 198, ['60', '61', '71', '72', '76', '82', '83'], '## ### ####'],
  ['NG', 'Nigeria', '+234', 'Africa', 55, 310, ['802', '803', '805', '806', '810', '813', '903'], '### ### ####'],
  ['KE', 'Kenya', '+254', 'Africa', 59, 215, ['70', '71', '72', '74', '79', '11'], '### ######'],
  ['EG', 'Egypt', '+20', 'Africa', 59, 244, ['10', '11', '12', '15'], '### ### ####'],
  ['MA', 'Morocco', '+212', 'Africa', 69, 165, ['61', '62', '65', '66', '67', '70'], '###-######'],
  ['GH', 'Ghana', '+233', 'Africa', 59, 146, ['24', '26', '27', '54', '55', '59'], '## ### ####'],
  ['TZ', 'Tanzania', '+255', 'Africa', 59, 138, ['71', '74', '75', '76', '78', '65'], '### ### ###'],
  ['UG', 'Uganda', '+256', 'Africa', 59, 122, ['70', '71', '75', '77', '78'], '### ######'],
  ['ET', 'Ethiopia', '+251', 'Africa', 65, 108, ['91', '92', '93', '94', '70'], '## ### ####'],
  ['DZ', 'Algeria', '+213', 'Africa', 65, 134, ['55', '66', '67', '77', '79'], '### ## ## ##'],
  ['TN', 'Tunisia', '+216', 'Africa', 69, 112, ['20', '22', '50', '55', '98'], '## ### ###'],
  ['NZ', 'New Zealand', '+64', 'Oceania', 119, 82, ['21', '22', '27', '29'], '## ### ####'],
  ['AF', 'Afghanistan', '+93', 'Asia', 69, 94, ['70', '72', '77', '78', '79'], '## ### ####'],
  ['AL', 'Albania', '+355', 'Europe', 79, 76, ['67', '68', '69'], '## ### ####'],
  ['AD', 'Andorra', '+376', 'Europe', 129, 24, ['3', '6'], '### ###'],
  ['AO', 'Angola', '+244', 'Africa', 69, 84, ['92', '93', '94', '99'], '### ### ###'],
  ['AG', 'Antigua and Barbuda', '+1268', 'Americas', 115, 22, ['464', '720', '770'], '###-####'],
  ['AM', 'Armenia', '+374', 'Asia', 75, 92, ['55', '77', '91', '93', '94', '99'], '## ######'],
  ['AZ', 'Azerbaijan', '+994', 'Asia', 75, 118, ['50', '51', '55', '70', '77'], '## ### ## ##'],
  ['BS', 'Bahamas', '+1242', 'Americas', 119, 28, ['357', '424', '557'], '###-####'],
  ['BB', 'Barbados', '+1246', 'Americas', 119, 26, ['230', '240', '820'], '###-####'],
  ['BY', 'Belarus', '+375', 'Europe', 85, 96, ['25', '29', '33', '44'], '## ###-##-##'],
  ['BZ', 'Belize', '+501', 'Americas', 95, 34, ['60', '61', '62', '66'], '###-####'],
  ['BJ', 'Benin', '+229', 'Africa', 65, 78, ['51', '61', '66', '96', '97'], '## ## ## ##'],
  ['BT', 'Bhutan', '+975', 'Asia', 79, 44, ['17', '77'], '## ## ## ##'],
  ['BO', 'Bolivia', '+591', 'Americas', 75, 98, ['6', '7'], '# ### ####'],
  ['BA', 'Bosnia and Herzegovina', '+387', 'Europe', 79, 82, ['61', '62', '63', '65', '66'], '## ### ###'],
  ['BW', 'Botswana', '+267', 'Africa', 75, 64, ['71', '72', '73', '74', '75'], '## ### ###'],
  ['BN', 'Brunei', '+673', 'Asia', 109, 38, ['7', '8'], '### ####'],
  ['BF', 'Burkina Faso', '+226', 'Africa', 65, 72, ['50', '60', '70', '76'], '## ## ## ##'],
  ['BI', 'Burundi', '+257', 'Africa', 69, 54, ['71', '75', '76', '79'], '## ## ## ##'],
  ['CV', 'Cabo Verde', '+238', 'Africa', 89, 32, ['59', '91', '98', '99'], '### ## ##'],
  ['KH', 'Cambodia', '+855', 'Asia', 59, 148, ['10', '12', '15', '16', '77', '92'], '## ### ###'],
  ['CM', 'Cameroon', '+237', 'Africa', 65, 114, ['65', '67', '68', '69'], '# ## ## ## ##'],
  ['CF', 'Central African Republic', '+236', 'Africa', 79, 28, ['70', '72', '75'], '## ## ## ##'],
  ['TD', 'Chad', '+235', 'Africa', 75, 42, ['62', '63', '66', '99'], '## ## ## ##'],
  ['CN', 'China', '+86', 'Asia', 119, 164, ['135', '138', '139', '150', '186', '188'], '### #### ####'],
  ['KM', 'Comoros', '+269', 'Africa', 85, 24, ['32', '33', '34'], '### ## ##'],
  ['CG', 'Congo (Republic)', '+242', 'Africa', 69, 58, ['04', '05', '06'], '## ### ####'],
  ['CD', 'Congo (DRC)', '+243', 'Africa', 65, 112, ['81', '82', '84', '89', '97', '99'], '### ### ###'],
  ['CR', 'Costa Rica', '+506', 'Americas', 85, 86, ['60', '61', '70', '83', '88'], '#### ####'],
  ['CI', 'Côte d\'Ivoire', '+225', 'Africa', 65, 108, ['01', '05', '07'], '## ## ## ## ##'],
  ['CU', 'Cuba', '+53', 'Americas', 99, 46, ['5'], '# #######'],
  ['CY', 'Cyprus', '+357', 'Europe', 99, 68, ['94', '95', '96', '97', '99'], '## ######'],
  ['DJ', 'Djibouti', '+253', 'Africa', 89, 28, ['77'], '## ## ## ##'],
  ['DM', 'Dominica', '+1767', 'Americas', 115, 20, ['235', '275', '615'], '###-####'],
  ['DO', 'Dominican Republic', '+1809', 'Americas', 85, 92, ['200', '550', '710', '850'], '###-####'],
  ['EC', 'Ecuador', '+593', 'Americas', 75, 116, ['98', '99', '96'], '## ### ####'],
  ['SV', 'El Salvador', '+503', 'Americas', 79, 88, ['60', '70', '71', '77', '78'], '#### ####'],
  ['GQ', 'Equatorial Guinea', '+240', 'Africa', 89, 26, ['222', '551'], '### ### ###'],
  ['ER', 'Eritrea', '+291', 'Africa', 95, 22, ['7'], '# ### ###'],
  ['SZ', 'Eswatini', '+268', 'Africa', 79, 36, ['76', '78', '79'], '#### ####'],
  ['FJ', 'Fiji', '+679', 'Oceania', 95, 42, ['7', '8', '9'], '### ####'],
  ['GA', 'Gabon', '+241', 'Africa', 75, 48, ['06', '07'], '## ## ## ##'],
  ['GM', 'Gambia', '+220', 'Africa', 69, 52, ['2', '3', '7', '9'], '### ####'],
  ['GE', 'Georgia', '+995', 'Asia', 75, 116, ['55', '57', '59'], '### ## ## ##'],
  ['GD', 'Grenada', '+1473', 'Americas', 115, 22, ['405', '415', '533'], '###-####'],
  ['GT', 'Guatemala', '+502', 'Americas', 75, 102, ['30', '40', '50', '55'], '#### ####'],
  ['GN', 'Guinea', '+224', 'Africa', 69, 68, ['62', '65', '66'], '### ## ## ##'],
  ['GW', 'Guinea-Bissau', '+245', 'Africa', 75, 34, ['95', '96'], '### ####'],
  ['GY', 'Guyana', '+592', 'Americas', 89, 40, ['6'], '### ####'],
  ['HT', 'Haiti', '+509', 'Americas', 75, 76, ['31', '34', '37', '44', '48'], '## ## ####'],
  ['HN', 'Honduras', '+504', 'Americas', 75, 94, ['3', '8', '9'], '####-####'],
  ['HK', 'Hong Kong', '+852', 'Asia', 119, 104, ['5', '6', '9'], '#### ####'],
  ['IS', 'Iceland', '+354', 'Europe', 129, 38, ['6', '7', '8'], '### ####'],
  ['IR', 'Iran', '+98', 'Middle East', 75, 140, ['912', '919', '935', '936', '990'], '### ### ####'],
  ['IQ', 'Iraq', '+964', 'Middle East', 75, 154, ['75', '77', '78', '79'], '### ### ####'],
  ['JM', 'Jamaica', '+1876', 'Americas', 95, 64, ['310', '420', '550', '876'], '###-####'],
  ['JO', 'Jordan', '+962', 'Middle East', 95, 98, ['77', '78', '79'], '# #### ####'],
  ['KZ', 'Kazakhstan', '+7', 'Asia', 75, 178, ['701', '702', '705', '707', '747', '777'], '(###) ###-##-##'],
  ['KI', 'Kiribati', '+686', 'Oceania', 115, 16, ['72', '73'], '########'],
  ['KP', 'North Korea', '+850', 'Asia', 199, 8, ['191', '192'], '### ### ####'],
  ['XK', 'Kosovo', '+383', 'Europe', 85, 58, ['44', '45', '48', '49'], '## ### ###'],
  ['KG', 'Kyrgyzstan', '+996', 'Asia', 69, 124, ['50', '55', '70', '77'], '### ### ###'],
  ['LA', 'Laos', '+856', 'Asia', 69, 86, ['20'], '## ########'],
  ['LB', 'Lebanon', '+961', 'Middle East', 89, 84, ['3', '70', '71', '76', '78', '81'], '## ######'],
  ['LS', 'Lesotho', '+266', 'Africa', 75, 42, ['5', '6'], '#### ####'],
  ['LR', 'Liberia', '+231', 'Africa', 69, 54, ['55', '77', '88'], '### ### ###'],
  ['LY', 'Libya', '+218', 'Africa', 75, 76, ['91', '92', '94', '95'], '##-#######'],
  ['LI', 'Liechtenstein', '+423', 'Europe', 149, 20, ['6', '7'], '### ## ##'],
  ['LU', 'Luxembourg', '+352', 'Europe', 129, 52, ['621', '661', '691'], '### ### ###'],
  ['MO', 'Macau', '+853', 'Asia', 125, 44, ['6'], '#### ####'],
  ['MG', 'Madagascar', '+261', 'Africa', 69, 78, ['32', '33', '34', '38'], '## ## ### ##'],
  ['MW', 'Malawi', '+265', 'Africa', 69, 68, ['88', '99', '98'], '### ### ###'],
  ['MV', 'Maldives', '+960', 'Asia', 99, 46, ['7', '9'], '###-####'],
  ['ML', 'Mali', '+223', 'Africa', 69, 74, ['6', '7', '9'], '## ## ## ##'],
  ['MT', 'Malta', '+356', 'Europe', 105, 48, ['77', '79', '99'], '#### ####'],
  ['MH', 'Marshall Islands', '+692', 'Oceania', 125, 14, ['455', '456'], '###-####'],
  ['MR', 'Mauritania', '+222', 'Africa', 75, 46, ['2', '3', '4'], '## ## ## ##'],
  ['MU', 'Mauritius', '+230', 'Africa', 85, 62, ['5'], '#### ####'],
  ['FM', 'Micronesia', '+691', 'Oceania', 125, 14, ['320', '920'], '### ####'],
  ['MD', 'Moldova', '+373', 'Europe', 75, 114, ['60', '68', '69', '78', '79'], '## ### ###'],
  ['MC', 'Monaco', '+377', 'Europe', 159, 18, ['6'], '# ## ## ## ##'],
  ['MN', 'Mongolia', '+976', 'Asia', 75, 72, ['88', '91', '94', '95', '99'], '#### ####'],
  ['ME', 'Montenegro', '+382', 'Europe', 85, 56, ['67', '68', '69'], '## ### ###'],
  ['MZ', 'Mozambique', '+258', 'Africa', 69, 88, ['82', '84', '86', '87'], '## ### ####'],
  ['MM', 'Myanmar', '+95', 'Asia', 65, 134, ['9'], '# ### ######'],
  ['NA', 'Namibia', '+264', 'Africa', 79, 54, ['81', '85'], '## ### ####'],
  ['NR', 'Nauru', '+674', 'Oceania', 129, 12, ['555', '556'], '### ####'],
  ['NI', 'Nicaragua', '+505', 'Americas', 79, 78, ['57', '77', '81', '88'], '#### ####'],
  ['NE', 'Niger', '+227', 'Africa', 69, 56, ['80', '90', '96', '98'], '## ## ## ##'],
  ['MK', 'North Macedonia', '+389', 'Europe', 79, 72, ['70', '71', '72', '75', '77'], '## ### ###'],
  ['PW', 'Palau', '+680', 'Oceania', 129, 12, ['775', '779'], '### ####'],
  ['PS', 'Palestine', '+970', 'Middle East', 89, 56, ['56', '59'], '## ### ####'],
  ['PA', 'Panama', '+507', 'Americas', 85, 76, ['6'], '####-####'],
  ['PG', 'Papua New Guinea', '+675', 'Oceania', 89, 44, ['7'], '#### ####'],
  ['PY', 'Paraguay', '+595', 'Americas', 75, 86, ['96', '97', '98', '99'], '### ######'],
  ['RW', 'Rwanda', '+250', 'Africa', 65, 92, ['72', '73', '78', '79'], '### ### ###'],
  ['KN', 'Saint Kitts and Nevis', '+1869', 'Americas', 119, 18, ['662', '762'], '###-####'],
  ['LC', 'Saint Lucia', '+1758', 'Americas', 119, 22, ['285', '484', '716'], '###-####'],
  ['VC', 'Saint Vincent & Grenadines', '+1784', 'Americas', 119, 18, ['430', '492', '528'], '###-####'],
  ['WS', 'Samoa', '+685', 'Oceania', 105, 22, ['72', '75', '77'], '#######'],
  ['SM', 'San Marino', '+378', 'Europe', 139, 16, ['66'], '## ######'],
  ['ST', 'São Tomé and Príncipe', '+239', 'Africa', 89, 20, ['98', '99'], '### ####'],
  ['SN', 'Senegal', '+221', 'Africa', 69, 94, ['70', '76', '77', '78'], '## ### ## ##'],
  ['SC', 'Seychelles', '+248', 'Africa', 109, 26, ['25', '26', '27'], '# ## ## ##'],
  ['SL', 'Sierra Leone', '+232', 'Africa', 69, 64, ['25', '30', '76', '78', '88'], '## ######'],
  ['SI', 'Slovenia', '+386', 'Europe', 95, 68, ['30', '31', '40', '41', '51', '70'], '## ### ###'],
  ['SB', 'Solomon Islands', '+677', 'Oceania', 115, 18, ['7', '8'], '### ####'],
  ['SO', 'Somalia', '+252', 'Africa', 75, 58, ['61', '63', '90'], '## #######'],
  ['SS', 'South Sudan', '+211', 'Africa', 79, 44, ['91', '92', '95', '97'], '### ### ###'],
  ['SD', 'Sudan', '+249', 'Africa', 75, 72, ['90', '91', '92', '99'], '## ### ####'],
  ['SR', 'Suriname', '+597', 'Americas', 89, 34, ['7', '8'], '###-####'],
  ['SY', 'Syria', '+963', 'Middle East', 79, 68, ['93', '94', '95', '96', '99'], '### ### ###'],
  ['TW', 'Taiwan', '+886', 'Asia', 119, 108, ['9'], '### ### ###'],
  ['TJ', 'Tajikistan', '+992', 'Asia', 69, 96, ['90', '91', '92', '93', '98'], '## ### ####'],
  ['TL', 'Timor-Leste', '+670', 'Asia', 89, 30, ['77', '78'], '#### ####'],
  ['TG', 'Togo', '+228', 'Africa', 69, 66, ['70', '90', '91', '92', '98'], '## ## ## ##'],
  ['TO', 'Tonga', '+676', 'Oceania', 115, 18, ['77', '84', '87'], '#####'],
  ['TT', 'Trinidad and Tobago', '+1868', 'Americas', 99, 48, ['290', '310', '460', '680'], '###-####'],
  ['TM', 'Turkmenistan', '+993', 'Asia', 85, 52, ['61', '62', '63', '64', '65'], '## ######'],
  ['TV', 'Tuvalu', '+688', 'Oceania', 129, 12, ['70', '90'], '######'],
  ['UY', 'Uruguay', '+598', 'Americas', 89, 74, ['91', '92', '94', '95', '98', '99'], '## ### ###'],
  ['UZ', 'Uzbekistan', '+998', 'Asia', 69, 144, ['90', '91', '93', '94', '95', '97', '99'], '## ### ## ##'],
  ['VU', 'Vanuatu', '+678', 'Oceania', 109, 22, ['5', '7'], '#######'],
  ['VA', 'Vatican City', '+379', 'Europe', 169, 10, ['06'], '## ########'],
  ['VE', 'Venezuela', '+58', 'Americas', 69, 118, ['412', '414', '416', '424', '426'], '###-#######'],
  ['YE', 'Yemen', '+967', 'Middle East', 75, 78, ['70', '71', '73', '77'], '### ### ###'],
  ['ZM', 'Zambia', '+260', 'Africa', 65, 92, ['95', '96', '97', '76', '77'], '### ######'],
  ['ZW', 'Zimbabwe', '+263', 'Africa', 69, 84, ['71', '73', '77', '78'], '## ### ####']
];

function scaleWhatsappPrice(raw) {
  return Math.min(60, Math.max(14, Math.round(14 + ((raw - 49) / 150) * 46)));
}

function scaleTelegramPrice(raw) {
  return Math.min(55, Math.max(10, Math.round(10 + ((raw - 49) / 150) * 38)));
}

const COUNTRIES = RAW_COUNTRIES.map(([iso, name, dial, region, rawPrice, stock, prefixes, pattern]) => {
  const whatsappPrice = scaleWhatsappPrice(rawPrice);
  const telegramPrice = scaleTelegramPrice(rawPrice);
  return {
    iso,
    name,
    dial,
    region,
    price: whatsappPrice,
    whatsappPrice,
    telegramPrice,
    stock,
    prefixes,
    pattern
  };
});

function normalizeService(service) {
  return String(service || '').toLowerCase() === 'telegram' ? 'Telegram' : 'WhatsApp';
}

function getServicePrice(country, service) {
  const svc = normalizeService(service);
  return svc === 'Telegram' ? country.telegramPrice : country.whatsappPrice;
}

const COUNTRY_MAP = new Map(COUNTRIES.map((c) => [c.iso, c]));

function getCountry(iso) {
  if (!iso) return null;
  return COUNTRY_MAP.get(String(iso).toUpperCase()) || null;
}

function randomDigits(count) {
  let out = '';
  for (let i = 0; i < count; i++) {
    out += String(crypto.randomInt(0, 10));
  }
  return out;
}

function generateCountryPhone(country) {
  const prefixes = country.prefixes && country.prefixes.length ? country.prefixes : ['9'];
  const prefix = prefixes[crypto.randomInt(0, prefixes.length)];
  const pattern = country.pattern || '### ### ####';
  const totalHash = (pattern.match(/#/g) || []).length;

  let digits = prefix;
  if (digits.length < totalHash) {
    digits += randomDigits(totalHash - digits.length);
  } else if (digits.length > totalHash) {
    digits = digits.slice(0, totalHash);
  }

  let idx = 0;
  let localFormatted = '';
  for (const ch of pattern) {
    if (ch === '#') {
      localFormatted += digits[idx++] || '0';
    } else {
      localFormatted += ch;
    }
  }

  const rawNumber = `${country.dial}${digits}`;
  const formattedNumber = `${country.dial} ${localFormatted}`;
  return { rawNumber, formattedNumber };
}

function generateWhatsappOtp() {
  const code = String(crypto.randomInt(100000, 1000000));
  const hyphenated = `${code.slice(0, 3)}-${code.slice(3)}`;
  const hashChars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let token = '';
  for (let i = 0; i < 11; i++) {
    token += hashChars[crypto.randomInt(0, hashChars.length)];
  }
  const smsBody = `<#> Your WhatsApp code: ${hyphenated}\n\nYou can also tap on this link to verify your phone: v.whatsapp.com/${code}\n\nDon't share this code with others\n${token}`;
  return { code, hyphenated, smsBody };
}

function generateTelegramOtp() {
  const code = String(crypto.randomInt(10000, 100000));
  const smsBody = `Login code: ${code}. Do not give this code to anyone, even if they say they are from Telegram!\n\nYou can also tap on this link to log in:\nhttps://t.me/login/${code}`;
  return { code, hyphenated: code, smsBody };
}

function generateServiceOtp(service) {
  return normalizeService(service) === 'Telegram' ? generateTelegramOtp() : generateWhatsappOtp();
}

module.exports = {
  COUNTRIES,
  getCountry,
  normalizeService,
  getServicePrice,
  generateCountryPhone,
  generateWhatsappOtp,
  generateTelegramOtp,
  generateServiceOtp
};
