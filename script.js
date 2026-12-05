const STORAGE_KEY = 'campus-care-data';
const SESSION_KEY = 'campus-care-session';
const ROLES = ['student', 'receptionist', 'doctor', 'pharmacist'];
const emptyData = () => ({ accounts: [], appointments: [], prescriptions: [], labs: [], inventory: [] });
const state = {
  data: emptyData(),
  user: null,
  storageError: false
};

function showNotification(message, type = 'success') {
  const banner = document.getElementById('notification-banner');
  if (!banner) return;
  banner.textContent = message;
  banner.className = `notification ${type} show`;
  window.clearTimeout(showNotification.timeoutId);
  showNotification.timeoutId = window.setTimeout(() => banner.classList.remove('show'), 4500);
}

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function makeId() {
  return window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function accountKey(value) {
  return String(value || '').trim().toLocaleLowerCase();
}

function persistData() {
  if (state.storageError) {
    showNotification('Browser storage is unavailable or invalid. Changes cannot be saved.', 'error');
    return false;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.data));
    return true;
  } catch (error) {
    console.error('Unable to save Campus Care data.', error);
    showNotification('Unable to save changes in this browser. Check available storage and try again.', 'error');
    return false;
  }
}

function loadData() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      const collections = ['accounts', 'appointments', 'prescriptions', 'labs', 'inventory'];
      if (!parsed || collections.some((collection) => !Array.isArray(parsed[collection]))) {
        throw new Error('Stored portal data does not have the expected format.');
      }
      state.data = parsed;
    }
  } catch (error) {
    console.error('Unable to load Campus Care data.', error);
    state.storageError = true;
    showNotification('Portal data could not be loaded. Stored data was left untouched; clear this site’s browser data only if you intend to reset it.', 'error');
  }
  try {
    const session = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
    if (session?.accountId) {
      state.user = state.data.accounts.find((account) => account.id === session.accountId && account.role === session.role) || null;
    }
  } catch (error) {
    console.error('Unable to restore the current portal session.', error);
    sessionStorage.removeItem(SESSION_KEY);
    showNotification('Your previous sign-in could not be restored. Please sign in again.', 'error');
  }
}

function setView(role) {
  const authenticated = Boolean(state.user);
  document.getElementById('auth-view').classList.toggle('hidden', authenticated);
  document.querySelectorAll('.dashboard').forEach((panel) => {
    panel.classList.toggle('hidden', !authenticated || panel.id !== `${role}-dashboard`);
  });
  document.getElementById('header-logout').classList.toggle('hidden', !authenticated);
}

function formValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function handleRegistration(event) {
  event.preventDefault();
  if (state.storageError) return showNotification('Account registration is unavailable because browser storage could not be loaded.', 'error');
  const form = event.currentTarget;
  const role = form.dataset.registerRole;
  const values = formValues(form);
  const username = String(values.username || '').trim();
  const password = String(values.password || '');
  const name = String(values.name || '').trim();
  if (!ROLES.includes(role) || !username || !name || password.length < 8) {
    return showNotification('Enter all required details and a password of at least 8 characters.', 'error');
  }
  if (state.data.accounts.some((account) => account.role === role && accountKey(account.username) === accountKey(username))) {
    return showNotification(`An account for this ${role} identifier already exists in this browser.`, 'error');
  }

  const account = {
    id: makeId(),
    role,
    username,
    password,
    name,
    email: String(values.email || '').trim(),
    department: String(values.department || '').trim(),
    phone: '',
    emergencyContact: ''
  };
  state.data.accounts.push(account);
  if (!persistData()) {
    state.data.accounts.pop();
    return;
  }
  form.reset();
  form.closest('details').open = false;
  showNotification(`${role === 'student' ? 'Student' : role[0].toUpperCase() + role.slice(1)} account created. You can now sign in.`, 'success');
}

function handleLogin(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const role = form.dataset.loginRole;
  const values = formValues(form);
  const account = state.data.accounts.find((entry) =>
    entry.role === role &&
    accountKey(entry.username) === accountKey(values.username) &&
    entry.password === values.password
  );
  if (!account) {
    showNotification('Those credentials do not match an account for this role on this browser.', 'error');
    return;
  }
  if (state.storageError) return showNotification('Sign-in is unavailable because browser storage could not be loaded.', 'error');
  state.user = account;
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({ accountId: account.id, role: account.role }));
  } catch (error) {
    console.error('Unable to save the portal session.', error);
    state.user = null;
    return showNotification('Unable to start a sign-in session in this browser.', 'error');
  }
  form.reset();
  renderAll();
  setView(role);
  showNotification(`Signed in to the ${role} portal.`, 'success');
}

function handleLogout() {
  state.user = null;
  sessionStorage.removeItem(SESSION_KEY);
  setView(null);
  showNotification('You have been signed out.', 'info');
}

function currentStudentAppointments() {
  return state.data.appointments.filter((item) => item.studentId === state.user.username);
}

function doctorCanAccess(appointment) {
  return state.user?.role === 'doctor' &&
    appointment.doctorEmail === accountKey(state.user.username) &&
    ['Confirmed', 'Completed'].includes(appointment.status);
}

function formatDate(value) {
  if (!value) return 'Date not set';
  return new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function emptyState(message) {
  return `<p class="empty-state">${escapeHTML(message)}</p>`;
}

function statusBadge(status) {
  const className = String(status).toLowerCase().replace(/[^a-z]+/g, '-');
  return `<span class="status-badge status-${escapeHTML(className)}">${escapeHTML(status)}</span>`;
}

function renderStudent() {
  const account = state.user;
  document.getElementById('student-welcome').textContent = `Welcome, ${account.name}`;
  const appointments = currentStudentAppointments();
  document.getElementById('student-appointments').innerHTML = appointments.length
    ? appointments.map((item) => `<article class="list-card">
        <div class="list-card-top"><strong>${escapeHTML(item.department)}</strong>${statusBadge(item.status)}</div>
        <p>${escapeHTML(formatDate(item.date))} at ${escapeHTML(item.time)} · ${escapeHTML(item.doctorEmail)}</p>
        <p>${escapeHTML(item.concern)}</p>
      </article>`).join('')
    : emptyState('Your appointment requests will appear here.');

  const prescriptions = state.data.prescriptions.filter((item) => item.studentId === account.username);
  document.getElementById('student-prescriptions').innerHTML = prescriptions.length
    ? prescriptions.map((item) => `<article class="list-card">
        <div class="list-card-top"><strong>${escapeHTML(item.medicationName)} ${escapeHTML(item.strength)}</strong>${statusBadge(item.status)}</div>
        <p>${escapeHTML(item.directions)} · Quantity: ${escapeHTML(item.quantity)}</p>
        <p>Prescribed by ${escapeHTML(item.doctorName)} · ${escapeHTML(formatDate(item.createdAt))}</p>
      </article>`).join('')
    : emptyState('No prescriptions have been issued to you.');

  const labs = state.data.labs.filter((item) => item.studentId === account.username);
  document.getElementById('student-labs').innerHTML = labs.length
    ? labs.map((item) => `<article class="list-card"><strong>${escapeHTML(item.testName)}</strong><p>${escapeHTML(item.notes || 'No additional notes.')}</p><p>Requested by ${escapeHTML(item.doctorName)} · ${escapeHTML(formatDate(item.createdAt))}</p></article>`).join('')
    : emptyState('No lab tests have been requested.');
}

function renderReceptionist() {
  const appointments = state.data.appointments;
  const pending = appointments.filter((item) => item.status === 'Pending').length;
  document.getElementById('reception-total').textContent = appointments.length;
  document.getElementById('reception-pending').textContent = pending;
  document.getElementById('reception-confirmed').textContent = appointments.filter((item) => item.status === 'Confirmed').length;
  const host = document.getElementById('receptionist-appointments');
  host.innerHTML = appointments.length ? appointments.map((item) => {
    const student = state.data.accounts.find((account) => account.role === 'student' && account.username === item.studentId);
    return `<article class="list-card">
      <div class="list-card-top"><strong>${escapeHTML(student?.name || 'Student')}</strong>${statusBadge(item.status)}</div>
      <p>${escapeHTML(item.studentId)} · ${escapeHTML(item.department)}</p>
      <p>${escapeHTML(formatDate(item.date))} at ${escapeHTML(item.time)} · Dr. ${escapeHTML(item.doctorEmail)}</p>
      <p class="list-detail"><strong>Reason:</strong> ${escapeHTML(item.concern)}</p>
      ${item.notes ? `<p class="list-detail"><strong>Notes:</strong> ${escapeHTML(item.notes)}</p>` : ''}
      ${item.status === 'Pending' ? `<button class="button button-soft" type="button" data-confirm-appointment="${escapeHTML(item.id)}">Confirm appointment</button>` : ''}
    </article>`;
  }).join('') : emptyState('There are no appointment requests yet.');
}

function patientHistory(studentId) {
  const visits = state.data.appointments.filter((item) => item.studentId === studentId && ['Confirmed', 'Completed'].includes(item.status));
  const prescriptions = state.data.prescriptions.filter((item) => item.studentId === studentId);
  const labs = state.data.labs.filter((item) => item.studentId === studentId);
  if (!visits.length && !prescriptions.length && !labs.length) return '<p>No previous clinical history is recorded.</p>';
  return `${visits.map((visit) => {
    const diagnosis = visit.diagnosis ? `<p><strong>Diagnosis:</strong> ${escapeHTML(visit.diagnosis)}</p>` : '';
    return `<div class="history-entry"><strong>${escapeHTML(formatDate(visit.date))} · ${escapeHTML(visit.department)}</strong><p>${escapeHTML(visit.concern)}</p>${diagnosis}</div>`;
  }).join('')}
  ${prescriptions.map((item) => `<div class="history-entry"><strong>Prescription: ${escapeHTML(item.medicationName)} ${escapeHTML(item.strength)}</strong><p>${escapeHTML(item.directions)}</p></div>`).join('')}
  ${labs.map((item) => `<div class="history-entry"><strong>Lab test: ${escapeHTML(item.testName)}</strong><p>${escapeHTML(item.notes || 'No additional notes.')}</p></div>`).join('')}`;
}

function renderDoctor() {
  const account = state.user;
  document.getElementById('doctor-welcome').textContent = `Your patient list, ${account.name}`;
  const appointments = state.data.appointments.filter(doctorCanAccess);
  document.getElementById('doctor-appointments').innerHTML = appointments.length ? appointments.map((item) => {
    const student = state.data.accounts.find((entry) => entry.role === 'student' && entry.username === item.studentId);
    const patientName = student?.name || 'Student';
    const stockOptions = state.data.inventory.map((medicine) =>
      `<option value="${escapeHTML(medicine.id)}">${escapeHTML(medicine.name)} · ${escapeHTML(medicine.strength)} (${Number(medicine.quantity)} in stock)</option>`
    ).join('');
    return `<article class="panel-card clinical-card">
      <div class="list-card-top"><div><p class="eyebrow">CONFIRMED PATIENT</p><h2>${escapeHTML(patientName)}</h2></div>${statusBadge(item.status)}</div>
      <div class="clinical-meta"><span>${escapeHTML(item.studentId)}</span><span>${escapeHTML(item.department)}</span><span>${escapeHTML(formatDate(item.date))} · ${escapeHTML(item.time)}</span></div>
      <p><strong>Reason for visit:</strong> ${escapeHTML(item.concern)}</p>
      ${item.notes ? `<p><strong>Student notes:</strong> ${escapeHTML(item.notes)}</p>` : ''}
      <details class="history-details"><summary>View patient history</summary><div class="history-content">${patientHistory(item.studentId)}</div></details>
      ${item.status === 'Confirmed' ? `<div class="clinical-actions">
        <form class="clinical-form" data-clinical-action="diagnosis" data-appointment-id="${escapeHTML(item.id)}">
          <h3>Record diagnosis</h3><label class="field"><span>Clinical notes / diagnosis</span><textarea name="diagnosis" rows="3" required>${escapeHTML(item.diagnosis || '')}</textarea></label><button class="button button-soft" type="submit">Save diagnosis</button>
        </form>
        <form class="clinical-form" data-clinical-action="prescription" data-appointment-id="${escapeHTML(item.id)}">
          <h3>Create prescription</h3>
          <label class="field"><span>Medication</span><select name="inventoryId" required><option value="">Select medication</option>${stockOptions}</select></label>
          <div class="field-pair"><label class="field"><span>Directions</span><input name="directions" placeholder="e.g. Take once daily" required /></label><label class="field"><span>Quantity</span><input name="quantity" type="number" min="1" step="1" required /></label></div>
          <button class="button button-soft" type="submit">Issue prescription</button>
        </form>
        <form class="clinical-form" data-clinical-action="lab" data-appointment-id="${escapeHTML(item.id)}">
          <h3>Request a lab test</h3><label class="field"><span>Test name</span><input name="testName" placeholder="e.g. Full blood count" required /></label><label class="field"><span>Notes <small>(optional)</small></span><input name="notes" /></label><button class="button button-soft" type="submit">Request test</button>
        </form>
        <button class="button button-outline" type="button" data-complete-appointment="${escapeHTML(item.id)}">Mark visit complete</button>
      </div>` : ''}
    </article>`;
  }).join('') : emptyState('No confirmed appointments are currently assigned to your work email.');
}

function renderPharmacist() {
  document.getElementById('pharmacist-welcome').textContent = `Medication services, ${state.user.name}`;
  const inventoryHost = document.getElementById('pharmacist-inventory');
  inventoryHost.innerHTML = state.data.inventory.length ? state.data.inventory.map((item) => `
    <article class="list-card inventory-card">
      <div class="list-card-top"><strong>${escapeHTML(item.name)} <span class="muted">${escapeHTML(item.strength)}</span></strong>${Number(item.quantity) > 0 ? `<span class="stock-label">${Number(item.quantity)} in stock</span>` : '<span class="status-badge status-out-of-stock">Out of stock</span>'}</div>
      <form class="inventory-update-form" data-inventory-id="${escapeHTML(item.id)}"><label class="field"><span>Update quantity</span><input name="quantity" type="number" min="0" step="1" value="${Number(item.quantity)}" required /></label><button class="button button-soft" type="submit">Save stock</button><button class="button button-outline" type="button" data-flag-stock="${escapeHTML(item.id)}">Flag out of stock</button></form>
    </article>`).join('') : emptyState('No medicines in inventory. Add an item to get started.');

  const queue = state.data.prescriptions.filter((item) => item.status === 'Pending');
  document.getElementById('pharmacist-prescriptions').innerHTML = queue.length ? queue.map((item) => {
    const patient = state.data.accounts.find((entry) => entry.role === 'student' && entry.username === item.studentId);
    const medicine = state.data.inventory.find((entry) => entry.id === item.inventoryId);
    const enoughStock = medicine && Number(medicine.quantity) >= Number(item.quantity);
    return `<article class="list-card">
      <div class="list-card-top"><strong>${escapeHTML(item.medicationName)} ${escapeHTML(item.strength)}</strong>${statusBadge(enoughStock ? 'Pending' : 'Out of stock')}</div>
      <p>Patient: ${escapeHTML(patient?.name || 'Student')} · ${escapeHTML(item.studentId)}</p>
      <p>${escapeHTML(item.directions)} · Quantity: ${escapeHTML(item.quantity)}</p>
      <p>Prescriber: ${escapeHTML(item.doctorName)}</p>
      <button class="button ${enoughStock ? 'button-primary' : 'button-outline'}" type="button" data-dispense-prescription="${escapeHTML(item.id)}" ${enoughStock ? '' : 'disabled'}>Dispense medication</button>
    </article>`;
  }).join('') : emptyState('There are no prescriptions waiting to be dispensed.');
}

function renderAll() {
  if (!state.user) return;
  if (state.user.role === 'student') renderStudent();
  if (state.user.role === 'receptionist') renderReceptionist();
  if (state.user.role === 'doctor') renderDoctor();
  if (state.user.role === 'pharmacist') renderPharmacist();
}

function handleBooking(event) {
  event.preventDefault();
  if (state.user?.role !== 'student') return showNotification('Only students can request appointments.', 'error');
  const form = event.currentTarget;
  const values = formValues(form);
  const appointment = {
    id: makeId(),
    studentId: state.user.username,
    department: String(values.department || '').trim(),
    doctorEmail: accountKey(values.doctorEmail),
    date: String(values.date || ''),
    time: String(values.time || ''),
    concern: String(values.concern || '').trim(),
    notes: String(values.notes || '').trim(),
    status: 'Pending',
    diagnosis: ''
  };
  if (!appointment.department || !appointment.doctorEmail || !appointment.date || !appointment.time || !appointment.concern) {
    return showNotification('Complete all required appointment details.', 'error');
  }
  if (appointment.date < new Date().toISOString().slice(0, 10)) return showNotification('Choose today or a future date for your appointment.', 'error');
  state.data.appointments.unshift(appointment);
  if (!persistData()) {
    state.data.appointments.shift();
    return;
  }
  form.reset();
  renderStudent();
  showNotification('Appointment requested. The reception team must confirm it before the doctor can access your case.', 'success');
}

function confirmAppointment(id) {
  if (state.user?.role !== 'receptionist') return showNotification('Only receptionists can confirm appointments.', 'error');
  const appointment = state.data.appointments.find((item) => item.id === id && item.status === 'Pending');
  if (!appointment) return showNotification('This appointment is no longer waiting for confirmation.', 'error');
  appointment.status = 'Confirmed';
  if (!persistData()) {
    appointment.status = 'Pending';
    return;
  }
  renderReceptionist();
  showNotification('Appointment confirmed and assigned to the doctor.', 'success');
}

function updatePatientDetails(event) {
  event.preventDefault();
  if (state.user?.role !== 'receptionist') return showNotification('Only receptionists can update patient details.', 'error');
  const values = formValues(event.currentTarget);
  const student = state.data.accounts.find((item) => item.role === 'student' && accountKey(item.username) === accountKey(values.studentNumber));
  if (!student) return showNotification('No student account with that student number exists in this browser.', 'error');
  const previous = { phone: student.phone, emergencyContact: student.emergencyContact, department: student.department };
  student.phone = String(values.phone || '').trim();
  student.emergencyContact = String(values.emergencyContact || '').trim();
  student.department = String(values.department || '').trim();
  if (!persistData()) {
    Object.assign(student, previous);
    return;
  }
  event.currentTarget.reset();
  showNotification('Student details updated.', 'success');
}

function handleClinicalAction(event) {
  event.preventDefault();
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return showNotification('Unable to read the clinical form.', 'error');
  const appointment = state.data.appointments.find((item) => item.id === form.dataset.appointmentId);
  if (!appointment || !doctorCanAccess(appointment) || appointment.status !== 'Confirmed') {
    return showNotification('This patient case is unavailable or is not assigned to your confirmed queue.', 'error');
  }
  const values = formValues(form);
  const action = form.dataset.clinicalAction;
  if (action === 'diagnosis') {
    const previous = appointment.diagnosis;
    appointment.diagnosis = String(values.diagnosis || '').trim();
    if (!appointment.diagnosis) return showNotification('Enter a diagnosis or clinical note before saving.', 'error');
    if (!persistData()) {
      appointment.diagnosis = previous;
      return;
    }
    showNotification('Diagnosis recorded in the patient history.', 'success');
  } else if (action === 'prescription') {
    const medicine = state.data.inventory.find((item) => item.id === values.inventoryId);
    const quantity = Number(values.quantity);
    if (!medicine || !Number.isInteger(quantity) || quantity < 1 || !String(values.directions || '').trim()) {
      return showNotification('Select a medication and enter valid directions and quantity.', 'error');
    }
    const prescription = {
      id: makeId(),
      appointmentId: appointment.id,
      studentId: appointment.studentId,
      doctorName: state.user.name,
      inventoryId: medicine.id,
      medicationName: medicine.name,
      strength: medicine.strength,
      directions: String(values.directions).trim(),
      quantity,
      status: 'Pending',
      createdAt: new Date().toISOString().slice(0, 10)
    };
    state.data.prescriptions.unshift(prescription);
    if (!persistData()) {
      state.data.prescriptions.shift();
      return;
    }
    form.reset();
    showNotification('Prescription issued to the patient and sent to the pharmacy queue.', 'success');
  } else if (action === 'lab') {
    const lab = {
      id: makeId(),
      appointmentId: appointment.id,
      studentId: appointment.studentId,
      doctorName: state.user.name,
      testName: String(values.testName || '').trim(),
      notes: String(values.notes || '').trim(),
      createdAt: new Date().toISOString().slice(0, 10)
    };
    if (!lab.testName) return showNotification('Enter the name of the requested test.', 'error');
    state.data.labs.unshift(lab);
    if (!persistData()) {
      state.data.labs.shift();
      return;
    }
    form.reset();
    showNotification('Lab test request added to the patient record.', 'success');
  } else {
    return showNotification('Unknown clinical action.', 'error');
  }
  renderDoctor();
}

function completeAppointment(id) {
  if (state.user?.role !== 'doctor') return showNotification('Only doctors can complete visits.', 'error');
  const appointment = state.data.appointments.find((item) => item.id === id);
  if (!appointment || !doctorCanAccess(appointment) || appointment.status !== 'Confirmed') {
    return showNotification('This appointment cannot be completed from your account.', 'error');
  }
  appointment.status = 'Completed';
  if (!persistData()) {
    appointment.status = 'Confirmed';
    return;
  }
  renderDoctor();
  showNotification('Visit marked complete. The case remains available in your assigned patient list.', 'success');
}

function addInventoryItem(event) {
  event.preventDefault();
  if (state.user?.role !== 'pharmacist') return showNotification('Only pharmacists can manage medication inventory.', 'error');
  const form = event.currentTarget;
  const values = formValues(form);
  const quantity = Number(values.quantity);
  if (!String(values.name || '').trim() || !String(values.strength || '').trim() || !Number.isInteger(quantity) || quantity < 0) {
    return showNotification('Enter a medication, strength, and valid non-negative quantity.', 'error');
  }
  const medicine = { id: makeId(), name: String(values.name).trim(), strength: String(values.strength).trim(), quantity };
  state.data.inventory.push(medicine);
  if (!persistData()) {
    state.data.inventory.pop();
    return;
  }
  form.reset();
  renderPharmacist();
  showNotification('Medication added to inventory.', 'success');
}

function updateInventory(event) {
  event.preventDefault();
  if (state.user?.role !== 'pharmacist') return showNotification('Only pharmacists can manage medication inventory.', 'error');
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return showNotification('Unable to read the inventory form.', 'error');
  const medicine = state.data.inventory.find((item) => item.id === form.dataset.inventoryId);
  const quantity = Number(formValues(form).quantity);
  if (!medicine || !Number.isInteger(quantity) || quantity < 0) return showNotification('Enter a valid non-negative stock quantity.', 'error');
  const previous = medicine.quantity;
  medicine.quantity = quantity;
  if (!persistData()) {
    medicine.quantity = previous;
    return;
  }
  renderPharmacist();
  showNotification(quantity ? 'Inventory quantity updated.' : 'Medicine marked out of stock.', 'success');
}

function flagOutOfStock(id) {
  if (state.user?.role !== 'pharmacist') return showNotification('Only pharmacists can manage medication inventory.', 'error');
  const medicine = state.data.inventory.find((item) => item.id === id);
  if (!medicine) return showNotification('Medication not found in inventory.', 'error');
  const previous = medicine.quantity;
  medicine.quantity = 0;
  if (!persistData()) {
    medicine.quantity = previous;
    return;
  }
  renderPharmacist();
  showNotification(`${medicine.name} flagged as out of stock.`, 'info');
}

function dispensePrescription(id) {
  if (state.user?.role !== 'pharmacist') return showNotification('Only pharmacists can dispense medication.', 'error');
  const prescription = state.data.prescriptions.find((item) => item.id === id && item.status === 'Pending');
  const medicine = prescription && state.data.inventory.find((item) => item.id === prescription.inventoryId);
  if (!prescription || !medicine) return showNotification('The prescription or its inventory item could not be found.', 'error');
  if (Number(medicine.quantity) < Number(prescription.quantity)) return showNotification('Insufficient stock to dispense this prescription.', 'error');
  const previousQuantity = medicine.quantity;
  medicine.quantity -= prescription.quantity;
  prescription.status = 'Dispensed';
  prescription.dispensedBy = state.user.name;
  prescription.dispensedAt = new Date().toISOString().slice(0, 10);
  if (!persistData()) {
    medicine.quantity = previousQuantity;
    prescription.status = 'Pending';
    delete prescription.dispensedBy;
    delete prescription.dispensedAt;
    return;
  }
  renderPharmacist();
  showNotification('Medication dispensed and inventory updated.', 'success');
}

function setupEventListeners() {
  document.querySelectorAll('[data-login-role]').forEach((form) => form.addEventListener('submit', handleLogin));
  document.querySelectorAll('[data-register-role]').forEach((form) => form.addEventListener('submit', handleRegistration));
  document.querySelectorAll('[data-logout]').forEach((button) => button.addEventListener('click', handleLogout));
  document.getElementById('student-appointment-form').addEventListener('submit', handleBooking);
  document.getElementById('patient-detail-form').addEventListener('submit', updatePatientDetails);
  document.getElementById('inventory-form').addEventListener('submit', addInventoryItem);
  document.addEventListener('submit', (event) => {
    if (event.target.matches('[data-clinical-action]')) handleClinicalAction(event);
    if (event.target.matches('[data-inventory-id]')) updateInventory(event);
  });
  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const confirmButton = target.closest('[data-confirm-appointment]');
    if (confirmButton) confirmAppointment(confirmButton.dataset.confirmAppointment);
    const completeButton = target.closest('[data-complete-appointment]');
    if (completeButton) completeAppointment(completeButton.dataset.completeAppointment);
    const flagButton = target.closest('[data-flag-stock]');
    if (flagButton) flagOutOfStock(flagButton.dataset.flagStock);
    const dispenseButton = target.closest('[data-dispense-prescription]');
    if (dispenseButton) dispensePrescription(dispenseButton.dataset.dispensePrescription);
  });
}

document.addEventListener('DOMContentLoaded', () => {
  loadData();
  setupEventListeners();
  if (state.user) {
    renderAll();
    setView(state.user.role);
  } else {
    setView(null);
  }
  document.querySelectorAll('input[type="date"]').forEach((input) => {
    input.min = new Date().toISOString().slice(0, 10);
  });
});
