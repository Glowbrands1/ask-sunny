## 22 Dec 2026: a form waiting for HR read "draft" on HR's list

**Same change in both apps, one pull request in each.**

HR reported exits "in draft status and therefore I can't approve them". The forms
were waiting for HR and could be approved from Pending HR approval, but Form Monitoring's
list said only "draft". For an HR approver the row now says where the
form is with HR (`hrRowStateFor`) and links to its approval page. Other readers'
rows, and what is stored, are unchanged.
